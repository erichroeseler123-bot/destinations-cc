import assert from "node:assert/strict";
import test from "node:test";
import { isObviousHelpRequestSpam } from "../lib/helpRequestSpam";

test("blocks honeypot and credential-link spam before inbox forwarding", () => {
  for (const input of [
    { name: "Guest", notes: "Need a tour", website: "https://spam.example" },
    { name: "You received $ 4,000 in your account. LOGIN ➡️ https://phish.example", notes: "", website: "" },
    { name: "3000 PROMO.! GET BONUS 📩➡️ https://phish.example", notes: "", website: "" },
    { name: "Visitor", notes: "Your balance has been credited with $3,000. SIGN IN", website: "" },
    { name: "* * * SCAM SERVICE 24/7 * * *", notes: "", website: "" },
  ]) assert.equal(isObviousHelpRequestSpam(input), true);
});

test("keeps real or uncertain travel inquiries for human triage", () => {
  for (const input of [
    { name: "Megan Dobbs", notes: "Need a ride for four from the airport.", website: "" },
    { name: "Heather Diver", notes: "Please update our hosted cruise listing.", website: "" },
    { name: "Jo", notes: "Can you help with $3,000 for a Vegas group trip?", website: "" },
    { name: "A B", notes: "https://example.com/our itinerary", website: "" },
  ]) assert.equal(isObviousHelpRequestSpam(input), false);
});
