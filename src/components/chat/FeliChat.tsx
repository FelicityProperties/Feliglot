"use client";

import { usePathname } from "next/navigation";
import { getLanguage } from "@/lib/languages";
import { useT } from "@/lib/i18n";
import { AiChat } from "./AiChat";

// Feli, the AI tutor. Not on the pages with a quiz: its answer bar needs the
// bottom of the screen. On phones the button sits above the tab bar.
export default function FeliChat() {
  const path = usePathname() ?? "/";
  const { t, lang } = useT();
  if (/^\/(admin|review)(\/|$)/.test(path) || /^\/learn\/[^/]+\/[^/]+/.test(path)) return null;
  return (
    <div className="[--aic-bottom:calc(4.75rem+env(safe-area-inset-bottom))] md:[--aic-bottom:1.25rem]">
      <AiChat
        name="Feli"
        lang={lang}
        dir={getLanguage(lang)?.dir ?? "ltr"}
        copy={{
          label: t("app.chat.label"),
          subtitle: t("app.chat.label"),
          hello: t("app.chat.hello"),
          starters: [],
          placeholder: t("app.chat.placeholder"),
          send: t("app.chat.send"),
          close: t("app.chat.close"),
          fresh: t("app.chat.fresh"),
          typing: t("app.chat.label"),
          note: t("app.chat.note"),
          privacy: t("app.footer.privacy"),
          error: t("app.chat.error"),
          limit: t("app.chat.error"),
        }}
      />
    </div>
  );
}
