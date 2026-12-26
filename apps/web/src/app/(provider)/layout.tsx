import type { ReactNode } from 'react';

export default function ProviderGroupLayout({ children }: { children: ReactNode }) {
  return <div data-route-group="provider">{children}</div>;
}
