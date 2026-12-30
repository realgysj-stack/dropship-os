import { SectionLink, type FooterProps } from "../contract";

/**
 * The page footer: an optional note plus the shop's own links. Links without both a label
 * and a destination are skipped so no dead control reaches a customer.
 */
export function FooterSection({ note, links, mode, onNavigate }: FooterProps) {
  const entries = links.filter((link) => link.label.trim().length > 0 && link.href.trim().length > 0);

  return (
    <section className="sf-sec sf-sec-footer">
      <div className="sf-wrap">
        <div className="sf-footer">
          {note.trim() ? <p className="sf-footer-note">{note}</p> : null}
          {entries.length > 0 ? (
            <nav className="sf-footer-links" aria-label="Shop links">
              {entries.map((link, index) => (
                <SectionLink
                  key={`${index}-${link.href}`}
                  href={link.href}
                  mode={mode}
                  onNavigate={onNavigate}
                  className="sf-footer-link"
                >
                  {link.label}
                </SectionLink>
              ))}
            </nav>
          ) : null}
        </div>
      </div>
    </section>
  );
}
