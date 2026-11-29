import type { Metadata } from "next";
import Link from "next/link";
import RideOptionsCard from "@/app/components/transportation/RideOptionsCard";
import {
  TRANSPORT_DIRECTORY,
  TRANSPORT_DIRECTORY_UPDATED_AT,
  getTransportEntriesByStatus,
  getTransportRegions,
} from "@/src/data/transport-directory";
import { SITE_IDENTITY } from "@/src/data/site-identity";
import { buildNoindexRobots } from "@/lib/seo/indexingPolicy";

const PAGE_URL = "https://destinationcommandcenter.com/transportation";

export const metadata: Metadata = {
  title: "Transportation Directory | Destination Command Center",
  description:
    "Destination transportation guides and supported venue coverage from Destination Command Center, starting with Colorado and Red Rocks.",
  alternates: { canonical: "/transportation" },
  robots: buildNoindexRobots(),
};

function JsonLd() {
  const data = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": PAGE_URL,
    url: PAGE_URL,
    name: "Transportation Directory",
    description: "Destination transportation guides and supported venue transportation coverage from Destination Command Center.",
    dateModified: TRANSPORT_DIRECTORY_UPDATED_AT,
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />;
}

function statusLabel(status: string) {
  return status.replace("_", " ");
}

export default function TransportationPage() {
  const active = getTransportEntriesByStatus("active");
  const limited = getTransportEntriesByStatus("limited");
  const comingSoon = getTransportEntriesByStatus("coming_soon");
  const regions = getTransportRegions();

  return (
    <main className="min-h-screen bg-zinc-950 text-white">
      <JsonLd />
      <div className="mx-auto max-w-6xl px-6 py-16 space-y-8">
        <header className="rounded-[2rem] border border-white/10 bg-[radial-gradient(circle_at_top,rgba(34,211,238,0.14),transparent_24%),linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.03))] p-7 shadow-[0_20px_70px_rgba(0,0,0,0.35)]">
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Transportation guides</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight md:text-5xl">
            Supported venue and destination transportation
          </h1>
          <p className="mt-4 max-w-4xl text-base leading-8 text-zinc-300">
            Use transportation guidance for supported venues and destinations, with clear coverage status for where execution is active, limited, partner-led, or still coming soon.
          </p>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-zinc-500">
            {SITE_IDENTITY.name} helps travelers find what is happening in a place and how to get there. Where transportation support exists, DCC points travelers to the right live ride path without turning this page into a generic operator directory.
          </p>
          <div className="mt-5 flex flex-wrap gap-3 text-sm text-zinc-300">
            <div className="rounded-full border border-white/10 bg-black/30 px-4 py-2">
              {TRANSPORT_DIRECTORY.length} supported entries
            </div>
            <div className="rounded-full border border-white/10 bg-black/30 px-4 py-2">
              Colorado-first launch
            </div>
            <div className="rounded-full border border-white/10 bg-black/30 px-4 py-2">
              Updated {TRANSPORT_DIRECTORY_UPDATED_AT}
            </div>
          </div>
        </header>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Active</p>
            <p className="mt-2 text-3xl font-black">{active.length}</p>
            <p className="mt-2 text-sm text-zinc-300">Coverage with live ride execution.</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Limited</p>
            <p className="mt-2 text-3xl font-black">{limited.length}</p>
            <p className="mt-2 text-sm text-zinc-300">Guide or custom/group transport coverage only.</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Coming soon</p>
            <p className="mt-2 text-3xl font-black">{comingSoon.length}</p>
            <p className="mt-2 text-sm text-zinc-300">Planned venue coverage without active execution yet.</p>
          </div>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">Launch region</p>
              <h2 className="mt-2 text-2xl font-bold">Colorado transportation coverage</h2>
            </div>
            <Link
              href="/transportation/colorado"
              className="rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-zinc-200 hover:bg-white/10"
            >
              Open Colorado coverage
            </Link>
          </div>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-zinc-300">
            Red Rocks is the active execution node. Major Denver venues, clubs, Boulder venues, and mountain venues are
            kept in limited or coming-soon status until they have real support.
          </p>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
          <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
            <div>
              <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">Mode Fit</p>
              <h2 className="mt-2 text-2xl font-bold">Choosing the wrong transport type is the real problem.</h2>
              <p className="mt-3 max-w-4xl text-sm leading-7 text-zinc-300">
                Most ride paths look similar until timing, cost, and return logistics start to matter. The cleanest move usually comes from solving both directions first, then using the transport type that can actually carry that plan.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/20 p-5">
              <div className="text-xs uppercase tracking-[0.18em] text-cyan-300">Plan transport in this order</div>
              <div className="mt-4 grid gap-3">
                {[
                  "1. When you need to arrive",
                  "2. How you are getting back",
                  "3. Then which transport option fits both directions",
                ].map((item) => (
                  <div key={item} className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-zinc-200">
                    {item}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <RideOptionsCard venueSlug="red-rocks-amphitheatre" sourcePage="/transportation" />

        <section className="rounded-3xl border border-emerald-400/25 bg-emerald-500/[0.06] p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.22em] text-emerald-300">
                Point-to-point airport, cruise-port, ski &amp; event transfers
              </p>
              <h2 className="mt-2 text-2xl font-bold text-white">
                Shared per-seat shuttles vs. private vehicle transfers on ShuttleYa
              </h2>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href="/go/dcc-to-shuttleya?target_path=%2Froutes&source_page=%2Ftransportation"
                data-dcc-next-step="shuttleya"
                className="rounded-xl bg-emerald-400 px-4 py-3 text-sm font-black text-zinc-950 hover:bg-emerald-300"
              >
                Compare Verified Corridors on ShuttleYa →
              </a>
              <a
                href="/go/dcc-to-shuttleya?corridor=denver-airport-to-breckenridge&dcc_corridor_id=dcc%3Acorridor%3Adenver-airport-to-breckenridge&source_page=%2Ftransportation"
                data-dcc-next-step="shuttleya-colorado"
                className="rounded-xl border border-emerald-300/40 bg-black/30 px-4 py-3 text-sm font-bold text-emerald-100 hover:bg-white/10"
              >
                DEN ↔ Breckenridge / Vail Corridors →
              </a>
            </div>
          </div>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-zinc-300">
            Compare scheduled per-seat shuttles against private SUVs, vans, and motorcoaches across verified Alaska cruise ports (Whittier, Seward), South Florida (MIA/FLL ↔ PortMiami), Seattle, Galveston, and Colorado I-70 ski corridors—sorted by verified fit rather than referral commission.
          </p>
        </section>

        <section className="rounded-3xl border border-cyan-400/25 bg-cyan-500/[0.06] p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">
                Chauffeured limousines, black cars &amp; Mercedes-Benz Sprinters
              </p>
              <h2 className="mt-2 text-2xl font-bold text-white">
                Airport transfers, Executive Sprinters &amp; stretch limousines on LimousineYa
              </h2>
            </div>
            <div className="flex flex-wrap gap-3">
              <a
                href="/go/dcc-to-limousineya?search_path=airport_p2p&source_page=%2Ftransportation"
                data-dcc-next-step="limousineya"
                className="rounded-xl bg-cyan-300 px-4 py-3 text-sm font-black text-zinc-950 hover:bg-cyan-200"
              >
                Compare Chauffeured Vehicles on LimousineYa →
              </a>
              <a
                href="/go/dcc-to-limousineya?target_path=%2Fsprinters&source_page=%2Ftransportation"
                data-dcc-next-step="limousineya-sprinters"
                className="rounded-xl border border-cyan-300/40 bg-black/30 px-4 py-3 text-sm font-bold text-cyan-100 hover:bg-white/10"
              >
                Executive vs. Limo Sprinters →
              </a>
            </div>
          </div>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-zinc-300">
            When luggage fit, baggage-claim meet-and-greet vs. curbside pickup, flight-tracked waiting grace periods, or forward-facing Executive Sprinters vs. lounge Sprinter Limousines matter more than shared corridor seats, continue to LimousineYa. Expiring driver check-ins and live operator pricing stay separate from the frozen catalog.
          </p>
        </section>

        <section className="rounded-3xl border border-amber-400/25 bg-amber-500/[0.06] p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.22em] text-amber-300">
                Multi-stop celebrations &amp; 14–46 pax charters
              </p>
              <h2 className="mt-2 text-2xl font-bold text-white">
                Private party buses &amp; group bus charters on PartyBusYa
              </h2>
            </div>
            <a
              href="/go/dcc-to-partybusya?party_size=16&source_page=%2Ftransportation"
              data-dcc-next-step="partybusya"
              className="rounded-xl bg-amber-400 px-4 py-3 text-sm font-black text-zinc-950 hover:bg-amber-300"
            >
              Compare Party Buses on PartyBusYa →
            </a>
          </div>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-zinc-300">
            When a group needs hourly multi-stop celebration routing, BYOB cabin rules, or 14–46 passenger party coaches rather than point-to-point corridor shuttles, continue to PartyBusYa. Operators set live pricing, open calendar dates, and day-of driver check-in separately from the frozen catalog.
          </p>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
          <p className="text-xs uppercase tracking-[0.22em] text-zinc-500">Regions</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {regions.map((region) => (
              <Link
                key={region}
                href={region === "Colorado" ? "/transportation/colorado" : "/transportation"}
                className="rounded-full border border-white/10 bg-black/20 px-4 py-2 text-sm text-zinc-200 hover:bg-white/10"
              >
                {region}
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
          <p className="text-xs uppercase tracking-[0.22em] text-zinc-500">Current entries</p>
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {TRANSPORT_DIRECTORY.map((entry) => (
              <Link
                key={entry.slug}
                href={entry.dccUrl}
                className="rounded-2xl border border-white/10 bg-black/20 p-4 hover:bg-white/10"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
                      {entry.city}, {entry.state}
                    </p>
                    <h3 className="mt-2 text-lg font-semibold text-white">{entry.name}</h3>
                  </div>
                  <span className="rounded-full border border-white/10 px-3 py-1 text-[11px] uppercase tracking-[0.14em] text-cyan-200">
                    {statusLabel(entry.serviceStatus)}
                  </span>
                </div>
                <p className="mt-3 text-sm text-zinc-300">{entry.notes}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
