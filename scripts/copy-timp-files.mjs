/**
 * Copies the Tailored Implant installers (.zip) that still live on Base44 into your Supabase "timp" bucket,
 * and points timp_app_versions.installer_url at the new file.
 *
 *   node --env-file=.env.local scripts/copy-timp-files.mjs --dry-run   (shows what it would do)
 *   node --env-file=.env.local scripts/copy-timp-files.mjs             (does it)
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local, the "timp" bucket
 * (supabase/migrations/20261127180000_tailored_implant.sql) and a big enough [storage] file_size_limit
 * in supabase/config.toml. Safe to run twice: rows already pointing at the bucket are skipped.
 */
import { createClient } from "@supabase/supabase-js";

const BUCKET = "timp";
const dryRun = process.argv.includes("--dry-run");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set (use --env-file=.env.local)");
const db = createClient(url, key, { auth: { persistSession: false } });

const slug = (s, fallback) =>
  String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\.zip$/i, "")
    .replace(/[^a-zA-Z0-9-_.]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 100) || fallback;

const { data: buckets, error: bErr } = await db.storage.listBuckets();
if (bErr) throw bErr;
if (!buckets.some((b) => b.id === BUCKET)) throw new Error(`Bucket "${BUCKET}" not found: run the tailored implant migration first`);

const { data: rows, error } = await db.from("timp_app_versions")
  .select("id, version, operative_system, installer_url").order("released_date");
if (error) throw error;

let copied = 0, skipped = 0, failed = 0;
for (const r of rows) {
  const label = `${r.version} ${r.operative_system ?? ""}`.trim();
  if (!/^https?:\/\//i.test(r.installer_url)) { skipped++; console.log(`skip  ${label}: already in the bucket`); continue; }

  // keep the original file name, without Base44's random prefix ("2db5e50e1_")
  const original = decodeURIComponent(r.installer_url.split("/").pop().split("?")[0]).replace(/^[a-f0-9]{9}_/, "");
  const path = `installers/${slug(r.version, "version")}/${slug(r.operative_system, "os")}-${slug(original, "installer")}.zip`;
  console.log(`${dryRun ? "would copy" : "copy"}  ${label}\n      from ${r.installer_url}\n      to   ${BUCKET}/${path}`);
  if (dryRun) continue;

  try {
    const res = await fetch(r.installer_url);
    if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("the downloaded file is not a zip");
    console.log(`      downloaded ${(bytes.length / 1024 / 1024).toFixed(1)} MB, uploading...`);

    const { error: upErr } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "application/zip", upsert: true });
    if (upErr) throw new Error(`upload failed: ${upErr.message}`);
    const { error: dbErr } = await db.from("timp_app_versions").update({ installer_url: path }).eq("id", r.id);
    if (dbErr) throw dbErr;
    copied++;
    console.log("      done");
  } catch (e) {
    failed++;
    console.error(`      FAILED: ${e.message}`);
  }
}
console.log(`\n${dryRun ? "[dry run] " : ""}copied ${copied}, skipped ${skipped}, failed ${failed}`);
