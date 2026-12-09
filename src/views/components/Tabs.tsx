/**
 * What it is: navigation tabs within an area (e.g., Pix → "Send | My keys").
 * Why it exists: separate sibling screens without cluttering the bottom bar. They are plain links (work without JS);
 *   the current tab is marked for screen readers with `aria-current`.
 * Used by: Pix pages (and the Statement, in the conversation with the agent).
 */
export interface TabItem {
  href: string;
  label: string;
  active?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  /** Description of the tab group for screen readers. */
  label: string;
}

/** Row of tabs with the current one highlighted. */
export function Tabs({ items, label }: TabsProps) {
  return (
    <nav class="m-tabs" aria-label={label}>
      {items.map((item) => (
        <a
          class={`m-tabs__item${item.active ? ' m-tabs__item--active' : ''}`}
          href={item.href}
          aria-current={item.active ? 'page' : undefined}
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}
