import type { Metadata } from "next";
import Page, {
  metadata as sharedMetadata,
} from "@/app/new-orleans/guides/first-time-new-orleans-tours/page";

export const metadata: Metadata = {
  ...sharedMetadata,
  title: "New Orleans Tour Matcher for First-Time Visitors (Pickup & Schedule)",
  description:
    "Answer three quick questions about your hotel location, car access, and schedule to match with verified local swamp, jazz, and French Quarter tours.",
  alternates: { canonical: "/guides/first-time-new-orleans-tours" },
};

export default Page;
