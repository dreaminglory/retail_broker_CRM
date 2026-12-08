import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { SearchX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/**
 * Not-found page inside the app shell. Next's built-in one hard-codes its colours, so in dark
 * mode it showed black text on the dark page (app-polish Task 17).
 */
export default async function DashboardNotFound() {
  const t = await getTranslations("NotFoundPage");

  return (
    <div className="mx-auto mt-12 max-w-md rounded-lg border bg-card p-8 text-center">
      <div className="mx-auto mb-4 inline-flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SearchX className="h-6 w-6" />
      </div>
      <h1 className="text-lg font-semibold">{t("title")}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
      <Link href="/today" className={buttonVariants({ variant: "outline", className: "mt-6" })}>
        {t("home")}
      </Link>
    </div>
  );
}
