import { Icon } from "@/components/icon";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-card border border-border bg-surface p-[22px] ${className}`}>{children}</div>;
}

export function CardHeader({ icon, title, right }: { icon: string; title: string; right?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-2.5">
      <div className="grid size-8 place-items-center rounded-[10px] bg-chip text-fg-muted">
        <Icon name={icon} className="size-4" />
      </div>
      <h3 className="text-[18px] leading-[1.3] font-medium">{title}</h3>
      {right && <div className="ml-auto">{right}</div>}
    </div>
  );
}

export function Segmented({ options, value }: { options: string[]; value: string }) {
  return (
    <div className="flex rounded-[10px] border border-line bg-sidebar p-[3px]">
      {options.map((o) => (
        <span key={o} className={`rounded-[7px] px-2.5 py-1 text-xs font-medium ${o === value ? "bg-surface text-fg shadow-card" : "text-fg-subtle"}`}>
          {o}
        </span>
      ))}
    </div>
  );
}
