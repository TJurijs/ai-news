"use client";
import { useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink, ImageOff, ImagePlus, Pencil, Trash2 } from "lucide-react";
import { articleSources, sourceLabel } from "@/lib/sources";
import type { Article } from "@/types";
import { loadableUrl } from "./editor/ImageCropper";

interface Props {
  article: Article;
  index: number;
  disabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

export function ArticleCard({ article, index, disabled, onEdit, onDelete, onMoveUp, onMoveDown }: Props) {
  const [broken, setBroken] = useState("");
  const image = article.imageUrl;
  return <article className="story panel">
    <button className="thumbnail" onClick={onEdit} aria-label={`Edit image for ${article.headline}`} disabled={disabled}>
      {image && broken !== image ?
        // eslint-disable-next-line @next/next/no-img-element
        <img src={loadableUrl(image)} onError={() => setBroken(image)} alt=""/>
        : image ? <><ImageOff/>Replace image</> : <><ImagePlus/>Add image</>}
    </button>
    <div className="story-body">
      <div className="story-meta">
        <span className="order">{String(index + 1).padStart(2, "0")}</span>
        {articleSources(article).map(url =>
          <a key={url} target="_blank" rel="noopener noreferrer" href={url}>{sourceLabel(url)} <ExternalLink size={11}/></a>)}
      </div>
      <h3><button onClick={onEdit} disabled={disabled}>{article.headline}</button></h3>
      <p>{article.summary}</p>
    </div>
    <div className="story-actions">
      <button className="icon-btn" disabled={disabled} title="Edit story" aria-label="Edit story" onClick={onEdit}><Pencil/></button>
      <button className="icon-btn" disabled={disabled || !onMoveUp} title="Move up" aria-label="Move up" onClick={onMoveUp}><ChevronUp/></button>
      <button className="icon-btn" disabled={disabled || !onMoveDown} title="Move down" aria-label="Move down" onClick={onMoveDown}><ChevronDown/></button>
      <button className="icon-btn delete" disabled={disabled} title="Delete story" aria-label="Delete story" onClick={onDelete}><Trash2/></button>
    </div>
  </article>;
}
