"use server";

import { revalidatePath } from "next/cache";
import { authorize, run } from "./guard";
import { canPublishTimp, TIMP_BUCKET } from "@/lib/timp";
import { slugFileName } from "@/lib/storage";
import type { TablesInsert } from "@/types/database";

/**
 * Publishing a new Tailored Implant version (supervisors + IT).
 * Installers are big, so the browser uploads the file straight to storage:
 *   1. prepareTimpUpload -> the server checks who you are and returns a one-time upload link
 *   2. the browser uploads the .zip with that link
 *   3. publishTimpVersion -> the server checks the file exists and saves the row
 */
export async function prepareTimpUpload(input: { version: string; operativeSystem: string; fileName: string }) {
  return run(async () => {
    const { admin } = await authorize({ check: canPublishTimp });
    const version = (input.version ?? "").trim();
    if (!version) throw new Error("Please enter a version number.");
    if (!/\.zip$/i.test(input.fileName ?? "")) throw new Error("Please select a .zip file.");

    const path = `installers/${slugFileName(version)}/${slugFileName(input.operativeSystem || "os")}-${Date.now()}-${slugFileName(input.fileName, "installer")}.zip`;
    const { data, error } = await admin.storage.from(TIMP_BUCKET).createSignedUploadUrl(path);
    if (error) throw new Error(error.message);
    return { path: data.path, token: data.token };
  });
}

export async function publishTimpVersion(input: {
  path: string;
  version: string;
  name: string;
  operativeSystem: string;
  state: string;
  releasedDate: string;
  description: string;
}) {
  return run(async () => {
    const { profile, admin } = await authorize({ check: canPublishTimp });

    const version = (input.version ?? "").trim();
    if (!version) throw new Error("Please enter a version number.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.releasedDate ?? "")) throw new Error("Please enter a valid release date.");
    if (!input.path?.startsWith("installers/")) throw new Error("Invalid file");

    // The file must really be in the bucket (uploaded in step 2)
    const folder = input.path.slice(0, input.path.lastIndexOf("/"));
    const fileName = input.path.slice(input.path.lastIndexOf("/") + 1);
    const { data: found, error: listErr } = await admin.storage.from(TIMP_BUCKET).list(folder, { search: fileName });
    if (listErr) throw new Error(listErr.message);
    if (!found?.some((f) => f.name === fileName)) throw new Error("The file upload didn't finish. Please try again.");

    const row: TablesInsert<"timp_app_versions"> = {
      version,
      name: input.name?.trim() || null,
      description: input.description?.trim() || null,
      operative_system: (input.operativeSystem || null) as TablesInsert<"timp_app_versions">["operative_system"],
      state: (input.state || null) as TablesInsert<"timp_app_versions">["state"],
      released_date: input.releasedDate,
      installer_url: input.path,
      created_by_id: profile.id,
    };
    const { error } = await admin.from("timp_app_versions").insert(row);
    if (error) {
      await admin.storage.from(TIMP_BUCKET).remove([input.path]); // no orphan installer
      throw new Error(error.message.includes("installer_url") ? "This file is already published." : error.message);
    }
    revalidatePath("/tailored-implant");
  });
}

/** Cancel after a failed/abandoned upload: removes the uploaded file. */
export async function discardTimpUpload(path: string) {
  return run(async () => {
    const { admin } = await authorize({ check: canPublishTimp });
    if (!path?.startsWith("installers/")) return;
    await admin.storage.from(TIMP_BUCKET).remove([path]);
  });
}
