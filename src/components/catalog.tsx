import Link from "next/link";
import type { Project } from "@/core/catalog";
import { CoverImage } from "./cover-image";
import { ProductCoverArt } from "./product-cover-art";

export function projectHref(project: Project, area: "products" | "projects") {
  const slug = area === "products" && project.id === "discord-auto-bot" ? "ku-ai" : project.id;
  return `/${area}/${encodeURIComponent(slug)}`;
}

export function projectName(project: Project) {
  return project.id === "discord-auto-bot" ? "KU AI（DiscordAutoBot）" : project.name;
}

export function ProjectCover({ project }: { project: Project }) {
  if (project.image) return <div className="catalog-cover">
    <CoverImage src={project.image} name={project.name} id={project.id} category={project.category} />
  </div>;
  return <div className="catalog-cover"><ProductCoverArt id={project.id} category={project.category} /></div>;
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
