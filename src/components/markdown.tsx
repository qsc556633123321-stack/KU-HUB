import { marked } from "marked";

export function Markdown({ value }: { value: string }) {
  const tokens = marked.lexer(value);
  return <div className="prose">{tokens.map((token,index) => {
    switch (token.type) {
      case "heading": return <h3 key={index}>{token.text}</h3>;
      case "list": return <ul key={index}>{token.items.map((item:{text:string}, i:number) => <li key={i}>{item.text}</li>)}</ul>;
      case "code": return <pre key={index}><code>{token.text}</code></pre>;
      case "space": return null;
      default: return <p key={index}>{"text" in token ? token.text : token.raw}</p>;
    }
  })}</div>;
}
