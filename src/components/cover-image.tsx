"use client";

import { useState } from "react";
import { ProductCoverArt } from "./product-cover-art";

export function CoverImage({ src, name, id, category }: { src:string; name:string; id:string; category:string }) {
  const [failed,setFailed] = useState("");
  if (failed === src) return <ProductCoverArt id={id} category={category} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={`${name} 封面`} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(src)} />;
}
