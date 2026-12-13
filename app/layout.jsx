import './globals.css';

export const metadata = {
  title: 'GenAI Inventory Assistant',
  description: 'Retail inventory, demand planning, and voice-assisted stock queries.'
};

export default function RootLayout({children}) {
  return <html lang="en"><body>{children}</body></html>;
}
