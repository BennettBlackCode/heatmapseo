import type { Metadata } from "next";
import { ForgotForm } from "@/components/account/password";

export const metadata: Metadata = { title: "Reset your password · HeatmapSEO" };

export default function ForgotPage() {
  return <ForgotForm />;
}
