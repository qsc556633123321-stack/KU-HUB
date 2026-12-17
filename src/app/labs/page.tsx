import { CatalogCard } from "@/components/catalog";
import { getPublicCatalog } from "@/platform/content";

export const dynamic = "force-dynamic";

const stages = ["Concept", "Prototype", "Alpha", "Beta", "Released"] as const;

export default async function Labs() {
  const projects = (await getPublicCatalog()).listLabs();
  return <section className="container page-section">
    <p className="eyebrow">KUHUB LABS</p><h1>技術實驗室</h1>
    <p className="muted">探索不同成熟度的公開實驗。缺少階段證據的項目列於「階段待確認」。</p>
    {[...stages, "階段待確認"].map((stage) => {
      const entries = projects.filter((project) => {
        const known = stages.find((value) => value.toLowerCase() === project.developmentStage?.toLowerCase());
        return (known ?? "階段待確認") === stage;
      });
      return <section className="page-section" key={stage}>
        <h2>{stage}</h2>
        {entries.length ? <div className="card-grid">{entries.map((project) => <CatalogCard key={project.id} project={project} />)}</div> :
          <p className="muted">此階段目前沒有已公開的實驗項目。</p>}
      </section>;
    })}
  </section>;
}
