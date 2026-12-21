"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Pelengkap tabel untuk tampilan mobile.
 *
 * Tabel tetap dirender sebagai <table> (struktur & data tidak berubah), lalu
 * setiap <td> diberi atribut `data-label` sesuai judul kolomnya. CSS di
 * globals.css memakai atribut itu untuk menampilkan tabel sebagai daftar kartu
 * pada layar < 768px, sehingga tidak ada scroll horizontal dan tidak ada
 * informasi yang hilang. Tanpa JavaScript, tabel tetap bisa digeser seperti
 * sebelumnya (fallback yang aman).
 */
export function TableAutoCards({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const applyLabels = () => {
      const tables = root.querySelectorAll("table");
      tables.forEach((table) => {
        const heads = Array.from(table.querySelectorAll("thead th")).map((th) =>
          (th.textContent ?? "").replace(/\s+/g, " ").trim()
        );
        table.querySelectorAll("tbody tr").forEach((row) => {
          const cells = Array.from(row.children);
          cells.forEach((cell, index) => {
            if (cell.tagName !== "TD") return;
            const td = cell as HTMLTableCellElement;
            const label = td.colSpan > 1 ? "" : (heads[index] ?? "");
            if (td.getAttribute("data-label") !== label) td.setAttribute("data-label", label);
            const parts = Array.from(td.childNodes).filter(
              (n) => !(n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() === "")
            );
            const stacked = label !== "" && parts.length > 1 ? "1" : null;
            if (td.getAttribute("data-stack") !== stacked) {
              if (stacked) td.setAttribute("data-stack", stacked);
              else td.removeAttribute("data-stack");
            }
          });
        });
      });
    };

    applyLabels();
    // Halaman ini server-rendered; pengamatan menjaga label tetap benar setelah
    // navigasi client-side atau perubahan isi tabel.
    const observer = new MutationObserver(applyLabels);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return <div ref={ref}>{children}</div>;
}
