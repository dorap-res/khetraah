import type { ReactNode } from 'react';

export default function OpsGroupLayout({ children }: { children: ReactNode }) {
  return <div data-route-group="ops">{children}</div>;
}
