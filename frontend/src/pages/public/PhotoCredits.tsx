import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Search } from "lucide-react";
import { Input } from "@/components/ui/form";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/misc";
import { titleCase } from "@/utils/format";

/** One row of /product-images/credits.csv (written by download_images.py). */
interface Credit { file: string; author: string; license: string; license_url: string; source: string; changes: string }

/** Minimal RFC 4180 CSV parser: quoted fields, escaped quotes ("") and commas/newlines inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

async function loadCredits(): Promise<Credit[]> {
  const res = await fetch("/product-images/credits.csv", { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load the photo credits (HTTP ${res.status}).`);
  const [head, ...rows] = parseCsv((await res.text()).replace(/^﻿/, ""));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])) as unknown as Credit);
}

/** "vegetables/onion-red.jpg" -> "Onion Red" */
const photoName = (file: string) => titleCase((file.split("/").pop() ?? file).replace(/\.[a-z]+$/i, "").replace(/-/g, " "));
const folderName = (file: string) => titleCase((file.split("/")[0] ?? "").replace(/-/g, " "));

export default function PhotoCredits() {
  const [q, setQ] = useState("");
  const { data, isLoading, error } = useQuery({ queryKey: ["photo-credits"], queryFn: loadCredits, staleTime: 10 * 60_000 });
  const groups = useMemo(() => {
    const t = q.trim().toLowerCase();
    const shown = (data ?? []).filter((c) => !t || [c.file, c.author, c.license].some((v) => v.toLowerCase().includes(t)));
    const by = new Map<string, Credit[]>();
    shown.forEach((c) => by.set(folderName(c.file), [...(by.get(folderName(c.file)) ?? []), c]));
    return [...by.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [data, q]);

  return (
    <div className="container-page py-12 sm:py-16">
      <div className="max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-wider text-emerald-600">Photo credits</p>
        <h1 className="mt-2 text-3xl font-bold sm:text-4xl">Product photos and their authors</h1>
        <p className="mt-3 leading-relaxed text-slate-600">
          The product photos on StockSync are real photographs shared under open licences, mostly from Wikimedia Commons.
          We gave each one a white background and cropped it to a square. Thank you to the photographers below.
        </p>
      </div>

      <div className="relative mt-8 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input className="pl-9" placeholder="Search by photo, author or licence" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search photo credits" />
      </div>

      {error ? <div className="mt-8"><ErrorState message={(error as Error).message} /></div> : isLoading ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      ) : groups.length === 0 ? <EmptyState icon={Search} title="No photos match your search" /> : (
        <div className="mt-8 space-y-10">
          <p className="num text-sm text-slate-500">{groups.reduce((n, [, c]) => n + c.length, 0)} photos</p>
          {groups.map(([folder, credits]) => (
            <section key={folder} aria-labelledby={`credits-${folder}`}>
              <h2 id={`credits-${folder}`} className="text-lg font-semibold">{folder}</h2>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {credits.map((c) => (
                  <li key={c.file} className="flex gap-4 rounded-xl border border-slate-200 bg-card p-3 shadow-card">
                    <div className="aspect-square h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-100 bg-card">
                      <img src={`/product-images/${c.file}`} alt={photoName(c.file)} loading="lazy" decoding="async" className="h-full w-full object-contain" />
                    </div>
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-heading">{photoName(c.file)}</p>
                      <p className="mt-0.5 text-slate-600"><span className="text-slate-400">By </span>{c.author || "Unknown author"}</p>
                      <p className="mt-1">
                        {c.license_url
                          ? <a href={c.license_url} target="_blank" rel="noopener noreferrer license" className="font-medium text-emerald-700 underline-offset-2 hover:underline">{c.license || "Licence"}</a>
                          : <span className="font-medium text-slate-700">{c.license || "Licence not stated"}</span>}
                        {c.source && <> · <a href={c.source} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-slate-500 underline-offset-2 hover:text-heading hover:underline">Source<ExternalLink className="h-3 w-3" /></a></>}
                      </p>
                      {c.changes && <p className="mt-1 text-xs text-slate-400">Changes: {c.changes}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <section aria-labelledby="credits-art" className="mt-12 rounded-xl border border-slate-200 bg-card p-5 text-sm shadow-card">
        <h2 id="credits-art" className="text-lg font-semibold">Illustrations and payment logos</h2>
        <ul className="mt-3 space-y-2 text-slate-600">
          <li>Category and empty-state 3D illustrations: <a className="font-medium text-primary hover:underline" href="https://github.com/microsoft/fluentui-emoji" target="_blank" rel="noopener noreferrer">Fluent Emoji</a> by Microsoft, <a className="text-primary hover:underline" href="https://github.com/microsoft/fluentui-emoji/blob/main/LICENSE" target="_blank" rel="noopener noreferrer license">MIT License</a>. Resized to WebP.</li>
          <li>GCash, Visa and Mastercard logos: Wikimedia Commons, public domain (not eligible for copyright). Trademarks of their owners.</li>
          <li>Maya logo: Maya Bank, Inc. / PayMaya Philippines, Inc., via Wikimedia Commons, <a className="text-primary hover:underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer license">CC BY 4.0</a>. Trademark of its owner.</li>
          <li>Logos are shown only to identify simulated payment options. StockSync is not affiliated with these companies and processes no real payments.</li>
        </ul>
      </section>
    </div>
  );
}
