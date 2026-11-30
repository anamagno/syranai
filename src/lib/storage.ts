/**
 * Files in Supabase Storage are saved in the database as a path inside their bucket
 * (e.g. "installers/v2.1.1-windows_x64.zip"). Old Base44 files are full links.
 * The link is built when the page loads, so moving Supabase to another server
 * doesn't break the stored values.
 */
export function publicFileUrl(bucket: string, stored: string) {
  if (/^https?:\/\//i.test(stored)) return stored;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "");
  return `${base}/storage/v1/object/public/${bucket}/${stored.replace(/^\//, "")}`;
}

/** Safe file name part for storage paths: no accents, spaces or symbols. */
export function slugFileName(name: string, fallback = "file") {
  return (
    name.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\.[a-z0-9]+$/i, "")
      .replace(/[^a-zA-Z0-9-_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || fallback
  );
}
