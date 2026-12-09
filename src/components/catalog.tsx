import Link from "next/link";
import type { Project } from "@/core/catalog";

export function projectHref(project: Project, area: "products" | "projects") {
  const slug = area === "products" && project.id === "discord-auto-bot" ? "ku-ai" : project.id;
  return `/${area}/${encodeURIComponent(slug)}`;
}

export function projectName(project: Project) {
  return project.id === "discord-auto-bot" ? "KU AI（DiscordAutoBot）" : project.name;
}

const accents = ["#7f86ef", "#4eaeb9", "#a86cc1", "#549f8d", "#7396dd"];
export function ProjectCover({ project }: { project: Project }) {
  const seed = Array.from(project.id).reduce((sum, value) => (sum * 31 + value.charCodeAt(0)) >>> 0, 0);
  return <div className="catalog-cover" aria-hidden="true">
    <svg viewBox="0 0 420 130" preserveAspectRatio="xMidYMid slice">
      <g fill="none" stroke={accents[seed % accents.length]} strokeWidth="1.7">
        {Array.from({ length: 7 }, (_, index) => {
          const x = 100 + index * 36;
          const y = 32 + ((seed >>> index) % 66);
          return <path key={x} opacity={0.43 + index * 0.08} d={`M${x - 25} 114V${y + 15}L${x} ${y}l25 15v${91 - y}M${x - 25} ${y + 15}l25 15 25-15M${x} ${y + 30}v${83 - y}`} />;
        })}
      </g>
    </svg>
  </div>;
}

export function CatalogCard({ project, area = "projects" }: { project: Project; area?: "projects" | "products" }) {
  return <article className="card catalog-card">
    <ProjectCover project={project} />
    <div className="catalog-body">
      <p className="eyebrow">{project.domain}</p>
      <h2><Link href={projectHref(project, area)}>{projectName(project)}</Link></h2>
      <p>{project.description}</p>
      <div className="catalog-tags">
        <span className="pill">{project.status}</span><span className="pill">{project.version}</span>
        {project.technologies.slice(0, 3).map((tag) => <span className="pill" key={tag}>{tag}</span>)}
      </div>
    </div>
  </article>;
}
