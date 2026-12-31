import { promises as fs } from "node:fs";
import https from "node:https";
import { basename } from "node:path";
import FormData from "form-data";
import { z } from "zod";
import { config } from "../../config/env";
import { retryOnce } from "../../utils/async-utils";
import { formatAndReportError } from "../../utils/error-utils";
import { IdentityServerAuthService } from "../auth/identity-server-auth";

const CONNECT_RETRY_DELAY_MS = 1000;

interface PortalRequestOptions {
  body?: string | Buffer;
  headers?: Record<string, string>;
}

/** The connection was never opened, so the portal cannot have received the request. */
function isConnectError(error: unknown): boolean {
  // Node tries every address of a host, and has one error for each when none of them answers.
  if (error instanceof AggregateError) {
    return error.errors.length > 0 && error.errors.every(isConnectError);
  }
  return (
    error instanceof Error &&
    "syscall" in error &&
    (error.syscall === "connect" || error.syscall === "getaddrinfo")
  );
}

/**
 * Makes a request to the portal API. Tries once more when the connection could not be opened; any
 * other failure is not repeated, because the portal may have processed the request.
 */
async function makePortalRequest(
  endpoint: string,
  options: PortalRequestOptions,
  accessToken: string,
): Promise<string> {
  return await retryOnce(
    () => sendPortalRequest(endpoint, options, accessToken),
    CONNECT_RETRY_DELAY_MS,
    isConnectError,
  );
}

/**
 * Makes an HTTP request to the portal API using Node.js https module
 * This provides better SSL certificate handling for localhost development
 */
async function sendPortalRequest(
  endpoint: string,
  options: PortalRequestOptions,
  accessToken: string,
): Promise<string> {
  const apiUrl = config.portalApiUrl();
  if (!apiUrl) {
    throw new Error("Portal API url is not configured.");
  }

  const url = new URL(apiUrl);
  const hostname = url.hostname;
  const port = url.port ? parseInt(url.port, 10) : url.protocol === "https:" ? 443 : 80;
  const path = `${url.pathname.replace(/\/$/, "")}${endpoint}`;

  return new Promise<string>((resolve, reject) => {
    const requestOptions = {
      hostname: hostname,
      port: port,
      path: path,
      method: "POST",
      headers: {
        ...options.headers,
        Authorization: `Bearer ${accessToken}`,
      },
      rejectUnauthorized: !apiUrl.includes("localhost"),
    };

    const req = https.request(requestOptions, (res) => {
      let data = "";

      res.on("data", (chunk) => {
        data += chunk;
      });

      res.on("end", () => {
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          resolve(data);
          return;
        }

        const reason = data || res.statusMessage || "Unknown error";
        reject(new Error(`Portal API call failed (${res.statusCode ?? "N/A"}): ${reason}`));
      });
    });

    req.on("error", (error) => {
      reject(error);
    });

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

// The portal's ids are sequential GUIDs. `z.uuid()` rejects those, because their version and variant
// digits can be anything.
export const WorkItemDtoSchema = z.object({
  projectName: z.string(),
  projectId: z.guid(),
  title: z.string(),
  description: z.string(),
  workItemUrl: z.string().nullable(),
  imageUrl: z.string().nullable(),
  imageFigure: z.string().nullable(),
  uploadedVideoProvider: z.string().nullable(),
  uploadedVideoEmbedUrl: z.string().nullable(),
  uploadedVideoUrl: z.string().nullable(),
});
export type WorkItemDto = z.infer<typeof WorkItemDtoSchema>;

const PostTaskRecordResponseSchema = z.object({
  workItemId: z.guid(),
});

/**
 * Sends work item details to the portal API.
 * Requires the user to be authenticated with IdentityServer.
 */
export async function SendWorkItemDetailsToPortal(
  payload: WorkItemDto,
): Promise<{ success: true; workItemId: string } | { success: false; error: string }> {
  const ids = IdentityServerAuthService.getInstance();
  const accessToken = await ids.getAccessToken();

  if (!accessToken) {
    return { success: false, error: "Failed to obtain access token" } as const;
  }

  const body = JSON.stringify(payload);

  try {
    const responseData = await makePortalRequest(
      "/desktopapp/post-task-record",
      {
        headers: {
          "Content-Type": "application/json",
        },
        body: body,
      },
      accessToken,
    );

    const parsed = JSON.parse(responseData);
    const validated = PostTaskRecordResponseSchema.parse(parsed);
    return { success: true, workItemId: validated.workItemId } as const;
  } catch (error) {
    const message = formatAndReportError(error, "portal_action");
    return { success: false, error: message } as const;
  }
}

export async function CancelWorkItemInPortal(
  workItemId: string,
): Promise<{ success: true } | { success: false; error: string }> {
  const ids = IdentityServerAuthService.getInstance();
  if (!(await ids.isAuthenticated())) {
    return { success: false, error: "User is not authenticated with IdentityServer" };
  }
  const accessToken = await ids.getAccessToken();

  if (!accessToken) {
    return { success: false, error: "Failed to obtain access token" } as const;
  }

  try {
    await makePortalRequest(
      `/desktopapp/work-items/${workItemId}:cancel`,
      {
        headers: {
          "Content-Type": "application/json",
        },
      },
      accessToken,
    );
    return { success: true } as const;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { success: false, error: message } as const;
  }
}

export const ScreenshotUploadResponseSchema = z.object({
  url: z.string().url(),
});
export type ScreenshotUploadResponse = z.infer<typeof ScreenshotUploadResponseSchema>;

/**
 * Uploads a screenshot to the portal's Azure Blob Storage and returns the public URL.
 * Requires the user to be authenticated with IdentityServer.
 */
export async function UploadScreenshotToPortal(
  screenshotPath: string,
): Promise<{ success: true; url: string } | { success: false; error: string }> {
  const ids = IdentityServerAuthService.getInstance();
  if (!(await ids.isAuthenticated())) {
    return { success: false, error: "User is not authenticated with IdentityServer" };
  }
  const accessToken = await ids.getAccessToken();

  if (!accessToken) {
    return { success: false, error: "Failed to obtain access token" } as const;
  }

  // Parse the portal API URL
  const apiUrl = config.portalApiUrl();
  if (!apiUrl) {
    return { success: false, error: "Portal API url is not configured." };
  }

  try {
    // Read the file
    const fileBuffer = await fs.readFile(screenshotPath);
    const fileName = basename(screenshotPath);
    const contentType = screenshotPath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";

    // Create FormData using the form-data library
    const form = new FormData();
    form.append("file", fileBuffer, {
      filename: fileName,
      contentType: contentType,
    });

    // Get the buffer and headers from FormData
    const body = form.getBuffer();
    const formHeaders = form.getHeaders();

    const responseData = await makePortalRequest(
      "/desktopapp/upload-screenshot",
      {
        headers: {
          ...formHeaders,
          "Content-Length": body.length.toString(),
        },
        body: body,
      },
      accessToken,
    );

    const parsed = JSON.parse(responseData);
    const validatedResponse = ScreenshotUploadResponseSchema.parse(parsed);

    return { success: true, url: validatedResponse.url };
  } catch (error) {
    const message = formatAndReportError(error, "portal_action");
    return { success: false, error: message };
  }
}
