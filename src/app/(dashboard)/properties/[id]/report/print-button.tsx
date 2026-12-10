"use client";

import { Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export function PrintButton() {
  const t = useTranslations("SellerReport");
  return (
    <Button type="button" emphasis="action" size="sm" onClick={() => window.print()}>
      <Printer className="mr-1.5 h-3.5 w-3.5" />
      {t("print")}
    </Button>
  );
}
