import type { ReactNode } from 'react';

export default function FarmerGroupLayout({ children }: { children: ReactNode }) {
  return <div data-route-group="farmer">{children}</div>;
}
