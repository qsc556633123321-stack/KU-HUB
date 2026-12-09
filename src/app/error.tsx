"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <section className="container page-section" role="alert"><h1>暫時無法載入</h1><p className="muted">請稍後重試。</p><button className="button button-primary" onClick={reset}>重新載入</button></section>;
}
