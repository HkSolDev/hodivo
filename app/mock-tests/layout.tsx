import React from 'react';
// Here, not inside the lazy panels: their stylesheet did not always load, and
// formulas without it show twice and stretch the page.
import 'katex/dist/katex.min.css';

export default function MockTestsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
