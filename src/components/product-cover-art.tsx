const productArt: Readonly<Record<string, string>> = {
  eventflow: "tickets",
  "discord-auto-bot": "core",
  kuhub: "portal",
  "online-rpg": "terrain",
  "unity-idle-rpg": "crystal",
  "discord-music-bot": "signal",
  "field-dispatch-assistant": "route",
  "multi-llm-router": "network",
  "tw-stock-dashboard": "chart",
  "auto-quest-translate-translations": "dictionary",
};

const categoryArt: Readonly<Record<string, string>> = {
  "Game Development": "terrain",
  "AI Tools": "network",
  Automation: "route",
  Bot: "signal",
};

export function ProductCoverArt({ id, category }: { id: string; category: string }) {
  const variant = (Object.hasOwn(productArt, id) && productArt[id]) ||
    (Object.hasOwn(categoryArt, category) && categoryArt[category]) || "portal";
  return <div className={`product-cover-art product-cover-art--${variant}`} aria-hidden="true">
    <div className="product-cover-art__scene">
      <span /><span /><span /><span /><span /><span />
    </div>
  </div>;
}
