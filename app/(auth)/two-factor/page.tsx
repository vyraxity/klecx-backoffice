import type { Metadata } from "next";
import { TwoFactorForm } from "@/components/auth/two-factor-form";

export const metadata: Metadata = { title: "Two-factor code" };

export default function TwoFactorPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">Two-factor code</h1>
      <TwoFactorForm />
    </>
  );
}
