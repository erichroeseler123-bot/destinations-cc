// Only discard clear automated/phishing submissions. Ambiguous inquiries stay in the reply queue.
export function isObviousHelpRequestSpam(input: {
  name: string;
  notes: string;
  website: string;
}): boolean {
  if (input.website.trim()) return true; // Hidden honeypot field.
  if (/<a\s+href\s*=|https?:\/\//i.test(input.name)) return true;
  const text = `${input.name} ${input.notes}`;
  return /\b(?:buy viagra|cialis|crypto airdrop|seo backlinks|buy instagram followers|telegram pump|slot gacor)\b/i.test(text)
    || /\b(?:your balance has been credited|you received\s*\$?\s*[\d,]+\s*(?:in your account|dollars)|you have\s*[\d,]+\s*dollars available in your account|scam service 24\/7|3000 promo)\b/i.test(text);
}
