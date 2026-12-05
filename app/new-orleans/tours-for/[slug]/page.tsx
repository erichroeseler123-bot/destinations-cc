import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getSeoPageBySlug } from "../../data/pageMap";
import SeoPageRenderer from "../../components/SeoPageRenderer";
import { buildSeoMetadata } from "../../lib/buildSeoMetadata";

export default async function TravelerFitPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const resolvedParams = await params;
  if (resolvedParams.slug === "first-time-visitors") {
    permanentRedirect("/guides/first-time-new-orleans-tours");
  }
  const record = getSeoPageBySlug(`tours-for/${resolvedParams.slug}`);
  if (!record || record.status === "draft") {
    notFound();
  }
  return <SeoPageRenderer page={record} />;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug?: string; categorySlug?: string; comparisonSlug?: string }>;
}): Promise<Metadata> {
  const p = await params;
  if (p.slug === "first-time-visitors") {
    return {
      title: "New Orleans Tour Matcher for First-Time Visitors (Pickup & Schedule)",
      alternates: { canonical: "/guides/first-time-new-orleans-tours" },
      robots: { index: false, follow: true },
    };
  }
  const record = getSeoPageBySlug(`tours-for/${p.slug}`);
  if (!record) return notFound();
  return buildSeoMetadata(record);
}
