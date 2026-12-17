"use client";

import { useState } from "react";
import Link from "next/link";
import type { Project } from "@/core/catalog";
import { ProjectCover, projectHref, projectName } from "./catalog";

export function ProductHero({products,title,description}: {products:Project[];title:string;description?:string}) {
  const [index,setIndex] = useState(0);
  const item = products[index] ?? products[0];
  return <section className="platform-hero" id="products" aria-label="精選展示">
    <div className="container platform-hero-grid">
      <div className="platform-hero-copy">
        <p className="eyebrow">KUHUB</p><h1>{title}</h1>
        {description && <p>{description}</p>}
        <div className="button-row"><Link className="button button-primary" href="/products">探索產品</Link><Link className="button" href="/downloads">前往下載中心</Link></div>
      </div>
      {item && <div className="platform-feature">
        <div className="platform-feature-cover"><ProjectCover project={item} /></div>
        <div className="platform-feature-info" aria-live="polite">
          <div><p className="eyebrow">{item.domain}</p><h2>{projectName(item)}</h2><p>{item.description}</p></div>
          <Link className="button button-secondary" href={projectHref(item,"products")}>產品詳情</Link>
        </div>
        {products.length > 1 && <div className="platform-switcher" aria-label="切換精選產品">
          {products.map((product,position)=><button key={product.id} type="button" aria-pressed={position===index} onClick={()=>setIndex(position)}>{projectName(product)}</button>)}
        </div>}
      </div>}
    </div>
  </section>;
}
