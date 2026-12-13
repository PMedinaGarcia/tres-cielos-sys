import { SupervisionScreen } from "@/components/supervision/supervision-screen";
import { Suspense } from "react";

export default function SupervisionPage() {
  return (
    <Suspense
      fallback={
        <p className="px-6 py-10 text-sm text-ink/50">Cargando supervisión…</p>
      }
    >
      <SupervisionScreen />
    </Suspense>
  );
}
