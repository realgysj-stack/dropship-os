import { AlertTriangle, CheckCircle2, Database, HardDrive, ShieldCheck } from "lucide-react";
import { DatabasePanel } from "@/components/admin/database-panel";
import { mongoStatus } from "@/lib/mongo/sync";

export const dynamic = "force-dynamic";
export const metadata = { title: "Database backups" };

/** 1234567 -> "1.2 MB" */
function bytes(value: number): string {
  if (value <= 0) return "0 KB";
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
}

export default async function DatabasePage() {
  const status = await mongoStatus();
  const newest = status.snapshots[0] ?? null;
  const healthy = status.configured && status.ping?.ok === true;

  return (
    <div className="px-5 py-7 sm:px-8">
      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Infrastructure</p>
        <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Database backups</h1>
        <p className="mt-1 text-[13px] text-muted">MongoDB holds a durable copy of the store database, so a deploy cannot wipe it</p>
      </div>

      {healthy ? (
        <div className="mt-5 flex max-w-3xl items-start gap-3 rounded-xl border border-[#cfe3d4] bg-moss-soft p-4 text-[12px] leading-relaxed text-moss">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          <p>
            Connected to <span className="font-medium">{status.database}</span>. {status.ping?.message} Snapshots are uploaded every two minutes and restored automatically when a new container starts with an empty database.
          </p>
        </div>
      ) : (
        <div className="mt-5 flex max-w-3xl items-start gap-3 rounded-xl border border-[#e8d9b8] bg-[#fbf3e2] p-4 text-[12px] leading-relaxed text-[#7a5a1e]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Not backing up yet</p>
            <p className="mt-1">{status.problem ?? status.error ?? "MongoDB did not answer the connection test."}</p>
            <p className="mt-1">Until this is connected, data lives only on the Render container and is lost on the next deploy.</p>
          </div>
        </div>
      )}

      <div className="mt-5 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Local database", value: bytes(status.localBytes), icon: HardDrive },
          { label: "Snapshots kept", value: String(status.snapshots.length), icon: Database },
          { label: "Newest backup", value: newest ? when(newest.takenAt) : "None yet", icon: ShieldCheck },
          { label: "Cluster database", value: status.database ?? "Not set", icon: Database },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-[#e6e4dd] bg-white p-3.5">
            <item.icon className="size-4 text-muted" />
            <p className="mt-2 truncate text-[13px] font-medium" title={item.value}>
              {item.value}
            </p>
            <p className="text-[11px] text-muted">{item.label}</p>
          </div>
        ))}
      </div>

      <div className="max-w-3xl">
        <DatabasePanel configured={status.configured} />
      </div>

      <section className="mt-5 max-w-3xl rounded-xl border border-[#e6e4dd] bg-white p-5">
        <h2 className="text-[13px] font-medium">Recent snapshots</h2>
        {status.snapshots.length === 0 ? (
          <p className="mt-2 text-[12px] text-muted">
            No snapshots yet. One is uploaded within two minutes of the app running, or press Back up now.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="text-[11px] uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-1.5 pr-4 font-medium">Taken</th>
                  <th className="py-1.5 pr-4 font-medium">Size</th>
                  <th className="py-1.5 pr-4 font-medium">Reason</th>
                  <th className="py-1.5 font-medium">Checksum</th>
                </tr>
              </thead>
              <tbody>
                {status.snapshots.map((snapshot) => (
                  <tr key={snapshot.id} className="border-t border-[#efeee8]">
                    <td className="py-2 pr-4">{when(snapshot.takenAt)}</td>
                    <td className="py-2 pr-4 text-muted">{bytes(snapshot.bytes)}</td>
                    <td className="py-2 pr-4 text-muted">{snapshot.reason}</td>
                    <td className="py-2 font-mono text-[11px] text-muted">{snapshot.sha256.slice(0, 12)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mt-4 max-w-3xl rounded-xl border border-[#e6e4dd] bg-white p-5 text-[12px] leading-relaxed">
        <h2 className="text-[13px] font-medium">How it works</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-4 text-muted">
          <li>A consistent snapshot of the SQLite database is uploaded to MongoDB every two minutes, when you press Back up now, and when the server is asked to shut down for a deploy.</li>
          <li>When a new container starts with no database file, the newest snapshot is downloaded before the first request, so the store reopens with your products, orders and settings.</li>
          <li>The last 20 snapshots are kept. Older ones are deleted automatically.</li>
          <li>This is a backup copy, not live replication: anything written in the final two minutes before a crash, without a clean shutdown, can be lost.</li>
          <li>The snapshot is the whole store database, including password hashes and encrypted integration keys. Treat the cluster as production infrastructure: a separate database user, a strong password, and no public sharing of the connection string.</li>
        </ul>
      </section>

      <section className="mt-4 max-w-3xl rounded-xl border border-[#e6e4dd] bg-white p-5 text-[12px] leading-relaxed">
        <h2 className="text-[13px] font-medium">Set it up</h2>
        <ol className="mt-2 list-decimal space-y-2 pl-4 text-muted">
          <li>
            Create a free cluster in{" "}
            <a className="underline decoration-line-strong underline-offset-2 hover:decoration-ink" href="https://www.mongodb.com/docs/atlas/getting-started/" target="_blank" rel="noreferrer">
              MongoDB Atlas
            </a>
            . The free tier is enough; the database is small.
          </li>
          <li>Create a database user for this app only, with read and write access. Do not reuse your Atlas account login.</li>
          <li>In Network Access, allow your Render service to connect. Render&apos;s outbound addresses are not fixed on every plan, so start with 0.0.0.0/0 and tighten it if you move to a plan with static egress.</li>
          <li>Copy the connection string, substituting the user and password, and URL-encode any special characters in the password.</li>
          <li>
            In the Render dashboard open your service, then Environment, and add <code className="rounded bg-paper-2 px-1">MONGODB_URI</code> with that string. Optionally add <code className="rounded bg-paper-2 px-1">MONGODB_DB</code>; it defaults to <code className="rounded bg-paper-2 px-1">dropship_os</code>.
          </li>
          <li>Redeploy, then return to this page and press Test connection. Press Back up now once it is green.</li>
        </ol>
        <p className="mt-3 text-muted">
          The connection string is read from the environment only, never from this page. A backup credential stored in the database could not restore that same database, so it has to live with the service.
        </p>
      </section>
    </div>
  );
}
