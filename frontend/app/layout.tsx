import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Renewals',
  description: 'Weekly renewal plan for customer success. Prototype with fictional data.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
