import {
  ChartBar, Crosshair, GearSix, GridNine, IdentificationCard, ListChecks, LockSimple, MapPin,
  SignOut, Sparkle, SquaresFour, Star, Storefront, UsersThree,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";

const icons: Record<string, PhosphorIcon> = {
  ChartBar, Crosshair, GearSix, GridNine, IdentificationCard, ListChecks, LockSimple, MapPin,
  SignOut, Sparkle, SquaresFour, Star, Storefront, UsersThree,
};

export function Icon({ name, className, weight = "fill" }: { name: string; className?: string; weight?: "fill" | "regular" | "bold" }) {
  const C = icons[name] ?? SquaresFour;
  return <C className={className} weight={weight} />;
}
