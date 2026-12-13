/**
 * Minimal typed client for the Sheets v4 and Drive v3 REST endpoints the
 * tools need. Uses fetch directly so it runs inside Cloudflare Workers.
 */
import { isInPrivateFolder } from "../vault";
import type { FetchLike } from "./auth";

const SHEETS_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_BASE = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_BASE = "https://www.googleapis.com/upload/drive/v3";

export type CellValue = string | number | boolean | null;

export interface SheetProperties {
  title: string;
  sheetId: number;
  index?: number;
  gridProperties?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SpreadsheetMetadata {
  spreadsheetId?: string;
  properties?: { title?: string; [key: string]: unknown };
  sheets?: Array<{ properties: SheetProperties; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface ValueRange {
  range?: string;
  majorDimension?: string;
  values?: CellValue[][];
}

export interface BatchUpdateResponse {
  spreadsheetId?: string;
  replies?: Array<Record<string, any>>;
  [key: string]: unknown;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
  md5Checksum?: string;
  size?: string;
  parents?: string[];
  createdTime?: string;
  modifiedTime?: string;
  owners?: Array<{ emailAddress?: string; [key: string]: unknown }>;
  webViewLink?: string;
  [key: string]: unknown;
}

export interface DriveFileList {
  files?: DriveFile[];
  nextPageToken?: string;
}

type Query = Record<string, string | number | boolean | string[] | undefined>;

export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "GoogleApiError";
  }
}

export interface GoogleClientOptions {
  getAccessToken: () => Promise<string>;
  fetch?: FetchLike;
}

function extractErrorMessage(data: unknown, status: number): string {
  if (typeof data === "object" && data !== null) {
    const error = (data as { error?: unknown }).error;
    if (typeof error === "object" && error !== null) {
      const message = (error as { message?: unknown }).message;
      if (typeof message === "string" && message) return message;
    }
    if (typeof error === "string" && error) return error;
  }
  if (typeof data === "string" && data.trim()) return data.trim();
  return `Google API request failed with status ${status}`;
}

export class GoogleClient {
  /** Name, type and parents by file ID. A client lives for one MCP request, so this never goes stale. */
  private readonly locations = new Map<string, Promise<DriveFile>>();

  constructor(private readonly options: GoogleClientOptions) {}

  /** Look up what a Drive ID is and which folders hold it, once per client. */
  locate(fileId: string): Promise<DriveFile> {
    const known = this.locations.get(fileId);
    if (known) return known;
    const lookup = this.drive.filesGet(fileId, { fields: "id, name, mimeType, parents", supportsAllDrives: true });
    this.locations.set(fileId, lookup);
    // Share a lookup that is in flight, but do not remember a failure.
    lookup.catch(() => this.locations.delete(fileId));
    return lookup;
  }

  /**
   * Every `sheets` method calls this first, because the tools take raw spreadsheet
   * IDs that no path check covers. A failed lookup refuses the call.
   */
  private async refusePrivate(spreadsheetId: string): Promise<void> {
    if (await isInPrivateFolder(this, await this.locate(spreadsheetId))) {
      throw new Error("This spreadsheet is in the private folder (90_Private), which this server does not read or write.");
    }
  }

  /**
   * Send a request. `body` is sent as JSON; `rawBody` is sent as-is with its own
   * content type. `responseType: "text"` returns the response body unparsed.
   */
  async request<T = unknown>(
    method: string,
    url: string,
    {
      query,
      body,
      rawBody,
      responseType = "json",
    }: { query?: Query; body?: unknown; rawBody?: { contentType: string; data: string }; responseType?: "json" | "text" } = {},
  ): Promise<T> {
    const target = new URL(url);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const item of value) target.searchParams.append(key, item);
        } else {
          target.searchParams.set(key, String(value));
        }
      }
    }
    const token = await this.options.getAccessToken();
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      accept: responseType === "text" ? "*/*" : "application/json",
    };
    let payload: string | undefined;
    if (rawBody !== undefined) {
      headers["content-type"] = rawBody.contentType;
      payload = rawBody.data;
    } else if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const fetchImpl = this.options.fetch ?? ((input, init) => fetch(input, init));
    const response = await fetchImpl(target.toString(), { method, headers, body: payload });
    const text = await response.text();
    if (response.ok && responseType === "text") return text as T;
    let data: unknown;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!response.ok) {
      throw new GoogleApiError(extractErrorMessage(data, response.status), response.status, data);
    }
    return (data ?? {}) as T;
  }

  readonly sheets = {
    get: async (
      spreadsheetId: string,
      options: { ranges?: string[]; includeGridData?: boolean; fields?: string } = {},
    ) => {
      await this.refusePrivate(spreadsheetId);
      return this.request<SpreadsheetMetadata>("GET", `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}`, {
        query: {
          ranges: options.ranges,
          includeGridData: options.includeGridData,
          fields: options.fields,
        },
      });
    },

    valuesGet: async (spreadsheetId: string, range: string, options: { valueRenderOption?: string } = {}) => {
      await this.refusePrivate(spreadsheetId);
      return this.request<ValueRange>(
        "GET",
        `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
        { query: { valueRenderOption: options.valueRenderOption } },
      );
    },

    valuesUpdate: async (spreadsheetId: string, range: string, values: CellValue[][], valueInputOption = "USER_ENTERED") => {
      await this.refusePrivate(spreadsheetId);
      return this.request<Record<string, unknown>>(
        "PUT",
        `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
        { query: { valueInputOption }, body: { values } },
      );
    },

    valuesBatchUpdate: async (spreadsheetId: string, body: { valueInputOption: string; data: ValueRange[] }) => {
      await this.refusePrivate(spreadsheetId);
      return this.request<Record<string, unknown>>(
        "POST",
        `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
        { body },
      );
    },

    batchUpdate: async (spreadsheetId: string, requests: Array<Record<string, unknown>>) => {
      await this.refusePrivate(spreadsheetId);
      return this.request<BatchUpdateResponse>(
        "POST",
        `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        { body: { requests } },
      );
    },

    copyTo: async (spreadsheetId: string, sheetId: number, destinationSpreadsheetId: string) => {
      await this.refusePrivate(spreadsheetId);
      await this.refusePrivate(destinationSpreadsheetId);
      return this.request<SheetProperties>(
        "POST",
        `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/sheets/${sheetId}:copyTo`,
        { body: { destinationSpreadsheetId } },
      );
    },
  };

  readonly drive = {
    filesCreate: (body: Record<string, unknown>, options: { fields?: string; supportsAllDrives?: boolean } = {}) =>
      this.request<DriveFile>("POST", `${DRIVE_BASE}/files`, {
        query: { fields: options.fields, supportsAllDrives: options.supportsAllDrives },
        body,
      }),

    filesGet: (fileId: string, options: { fields?: string; supportsAllDrives?: boolean } = {}) =>
      this.request<DriveFile>("GET", `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}`, {
        query: { fields: options.fields, supportsAllDrives: options.supportsAllDrives },
      }),

    /** Download a non-Google file's bytes as text. */
    filesGetText: (fileId: string) =>
      this.request<string>("GET", `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}`, {
        query: { alt: "media" },
        responseType: "text",
      }),

    /** Replace a file's content, keeping its ID, name and parents. */
    filesUpdateMedia: (fileId: string, data: string, contentType: string, options: { fields?: string } = {}) =>
      this.request<DriveFile>("PATCH", `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}`, {
        query: { uploadType: "media", fields: options.fields },
        rawBody: { contentType, data },
      }),

    filesList: (query: Query) => this.request<DriveFileList>("GET", `${DRIVE_BASE}/files`, { query }),

    filesDelete: (fileId: string, options: { supportsAllDrives?: boolean } = {}) =>
      this.request<Record<string, unknown>>("DELETE", `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}`, {
        query: { supportsAllDrives: options.supportsAllDrives },
      }),

    permissionsCreate: (
      fileId: string,
      body: Record<string, unknown>,
      options: { sendNotificationEmail?: boolean; fields?: string } = {},
    ) =>
      this.request<{ id?: string }>("POST", `${DRIVE_BASE}/files/${encodeURIComponent(fileId)}/permissions`, {
        query: { sendNotificationEmail: options.sendNotificationEmail, fields: options.fields },
        body,
      }),
  };
}
