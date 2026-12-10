import { btnPrimary } from "@/components/ui/controls";
import { PageActions } from "@/components/ui/page-actions";

/** The page's one call to action, at the right of the top bar. */
export const pageCta = `${btnPrimary} !h-10 !px-4 !text-[14.5px]`;

/**
 * A page's header. The top bar already names the page, so the name is only for screen readers;
 * the page's view switches and its own action go to the right of the top bar.
 */
export function PageHead({ title, children, className = "" }: { title: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <>
      <h1 className="sr-only">{title}</h1>
      <PageActions className={className}>{children}</PageActions>
    </>
  );
}
