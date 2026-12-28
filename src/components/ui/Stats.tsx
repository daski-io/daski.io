export interface Stat {
  label: string;
  value: string;
}

export function Stats({ items }: { items: readonly Stat[] }) {
  return (
    <div className="card">
      <dl className={items.length === 3 ? 'stats stats-3' : 'stats'}>
        {items.map((item) => (
          <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>
        ))}
      </dl>
    </div>
  );
}
