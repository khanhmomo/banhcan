import { vi } from '@/lib/vi';
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  MapPin,
  Truck,
  Users,
  type LucideIcon,
} from 'lucide-react';

export type OperationsNavItem = {
  href: '/orders' | '/customers' | '/kitchen' | '/delivery' | '/reports' | '/locations';
  label: string;
  shortLabel: string;
  description: string;
  icon: LucideIcon;
};

export const operationsNavItems: OperationsNavItem[] = [
  {
    href: '/orders',
    label: vi.nav.orders,
    shortLabel: 'Đơn',
    description: vi.nav.descriptions.orders,
    icon: ClipboardList,
  },
  {
    href: '/customers',
    label: vi.nav.customers,
    shortLabel: 'Khách',
    description: vi.nav.descriptions.customers,
    icon: Users,
  },
  {
    href: '/kitchen',
    label: vi.nav.kitchen,
    shortLabel: 'Bếp',
    description: vi.nav.descriptions.kitchen,
    icon: ChefHat,
  },
  {
    href: '/delivery',
    label: vi.nav.delivery,
    shortLabel: 'Giao',
    description: vi.nav.descriptions.delivery,
    icon: Truck,
  },
  {
    href: '/reports',
    label: vi.nav.reports,
    shortLabel: 'Thu',
    description: vi.nav.descriptions.reports,
    icon: BarChart3,
  },
  {
    href: '/locations',
    label: vi.nav.locations,
    shortLabel: 'Địa chỉ',
    description: vi.nav.descriptions.locations,
    icon: MapPin,
  },
];
