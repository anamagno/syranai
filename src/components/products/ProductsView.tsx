"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { BookOpen, ChevronRight, HeartPulse, Layers, Package, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Accessibility, DocLinks } from "@/lib/products";

export type ProductCardData = {
  id: string;
  name: string;
  badge: string | null;
  accessibility: Accessibility;
  imageUrl: string | null;
  description: string | null;
  surgicalProtocols: DocLinks;
  ifuDocs: DocLinks;
  isActive: boolean;
  taskCount: number;
  order: number;
};

/** Staff see the catalog split by accessibility, in this order. */
const SECTIONS: { key: Accessibility; title: string }[] = [
  { key: "external", title: "External Products" },
  { key: "private", title: "Private Products" },
  { key: "internal", title: "Internal Products" },
  { key: "complementary", title: "Complementary Products" },
];

const GRID = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5";

export function ProductsView({ products, grouped, canCreate, docLang }: {
  products: ProductCardData[];
  /** false for doctors/distributors: one grid, no sections */
  grouped: boolean;
  canCreate: boolean;
  docLang: string;
}) {
  const [search, setSearch] = useState("");
  const visible = useMemo(
    () => products.filter((p) => !search || p.name.toLowerCase().includes(search.toLowerCase())),
    [products, search],
  );

  const grid = (list: ProductCardData[]) => (
    <div className={GRID}>
      {list.map((p, i) => <ProductCard key={p.id} product={p} index={i} docLang={docLang} />)}
    </div>
  );

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-3">
            <Package className="w-8 h-8 text-primary" /> Products
          </h1>
          <p className="text-muted-foreground mt-1">{visible.length} products in catalog</p>
        </div>
        {canCreate && (
          <Button asChild className="gap-2">
            <Link href="/products/new"><Plus className="w-4 h-4" /> New Product</Link>
          </Button>
        )}
      </motion.div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input placeholder="Search products..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
      </div>

      {visible.length === 0 ? (
        <Card className="p-12 text-center text-muted-foreground">
          {canCreate && !products.length ? "No products yet. Create your first product." : "No products available."}
        </Card>
      ) : !grouped ? (
        grid(visible)
      ) : (
        SECTIONS.map(({ key, title }) => {
          const list = visible.filter((p) => p.accessibility === key);
          if (!list.length) return null;
          return (
            <section key={key} className="space-y-4">
              <h2 className="text-lg font-semibold mt-4">{title}</h2>
              {grid(list)}
            </section>
          );
        })
      )}
    </div>
  );
}

/** Link for a document in the user's language: falls back to English, then to any language. */
function pickDoc(docs: DocLinks, lang: string): string | null {
  return docs[lang] ?? docs.en ?? Object.values(docs)[0] ?? null;
}

function ProductCard({ product: p, index, docLang }: { product: ProductCardData; index: number; docLang: string }) {
  const router = useRouter();
  const href = `/products/${p.id}`;
  const surgical = pickDoc(p.surgicalProtocols, docLang);
  const ifu = pickDoc(p.ifuDocs, docLang);

  // Same as Base44: the document opens inside the product page
  const openDoc = (e: React.MouseEvent, docType: "surgical_protocol" | "ifu_doc", docs: DocLinks) => {
    e.preventDefault();
    e.stopPropagation();
    const lang = docs[docLang] ? docLang : docs.en ? "en" : Object.keys(docs)[0];
    router.push(`${href}?docType=${docType}&lang=${lang}`);
  };

  const card = (
    <div className={`group bg-card rounded-2xl transition-all duration-300 h-full ${
      p.isActive ? "border border-border hover:shadow-lg hover:border-primary/30" : "opacity-50 border-2 border-dashed border-border"}`}>
      <div className="aspect-video bg-muted relative overflow-hidden rounded-t-2xl">
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- images come from Base44 or Supabase storage
          <img src={p.imageUrl} alt={p.name} loading="lazy"
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Package className="w-12 h-12 text-muted-foreground/40" />
          </div>
        )}
        {p.badge && (
          <Badge className="absolute top-3 left-3 bg-white/90 text-foreground border-0 shadow-sm hover:bg-white/90">{p.badge}</Badge>
        )}
        {!p.isActive && (
          <Badge className="absolute top-3 right-3 bg-white/90 text-muted-foreground border-0 hover:bg-white/90">Temporary</Badge>
        )}
      </div>
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-foreground truncate">{p.name}</h3>
            {p.description && <p className="text-sm text-muted-foreground mt-1 line-clamp-2 whitespace-pre-line">{p.description}</p>}
          </div>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 mt-1 group-hover:text-primary transition-colors" />
        </div>
        {(surgical || ifu || p.taskCount > 0) && (
          <div className="flex items-center gap-1 mt-3 pt-3 border-t border-border min-h-9">
            {surgical && (
              <DocButton label="Open Surgical Protocol" onClick={(e) => openDoc(e, "surgical_protocol", p.surgicalProtocols)}>
                <HeartPulse className="w-3.5 h-3.5" />
              </DocButton>
            )}
            {ifu && (
              <DocButton label="Open IFU" onClick={(e) => openDoc(e, "ifu_doc", p.ifuDocs)}>
                <BookOpen className="w-3.5 h-3.5" />
              </DocButton>
            )}
            {p.taskCount > 0 && (
              <span className="text-xs text-muted-foreground flex items-center gap-1 ml-auto">
                <Layers className="w-3 h-3" /> {p.taskCount} tasks
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.06, 0.4), duration: 0.4 }} className="h-full">
      {/* Inactive ("Temporary") products can't be opened, same as Base44 */}
      {p.isActive ? <Link href={href} className="block h-full">{card}</Link> : card}
    </motion.div>
  );
}

function DocButton({ label, onClick, children }: { label: string; onClick: (e: React.MouseEvent) => void; children: React.ReactNode }) {
  return (
    <div className="relative group/doc">
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-primary" onClick={onClick} aria-label={label}>
        {children}
      </Button>
      <span className="absolute left-1/2 -translate-x-1/2 bottom-full mb-1 whitespace-nowrap text-xs bg-foreground text-background px-1.5 py-1 rounded opacity-0 group-hover/doc:opacity-100 transition-opacity pointer-events-none z-50">
        {label}
      </span>
    </div>
  );
}
