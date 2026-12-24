import { LANGUAGES } from "@/lib/languages";
import { UNITS, CONCEPTS } from "@/lib/curriculum";

export function GET() {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://feliglot.vercel.app").replace(/\/+$/, "");
  const lines = [
    "# Feliglot",
    "",
    "> A language-learning website with " + LANGUAGES.length + " language courses. Learn " + CONCEPTS.length + " everyday phrases across " + UNITS.length + " short lessons, with audio, flashcards, and quizzes.",
    "",
    "## Public learning resources",
    "- [Home](" + base + "/)",
    "- [All language courses](" + base + "/learn)",
    "- [Translate and learn](" + base + "/translate)",
    "- [Sitemap](" + base + "/sitemap.xml)",
    "",
    "## Courses",
    ...LANGUAGES.map((l) => "- [" + l.name + " (" + l.nativeName + ")](" + base + "/learn/" + l.code + ")"),
    "",
    "Each course links to its lessons. Progress and account information are private and are not part of this summary.",
  ];
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
