import Image from "next/image";
import { brandLogo } from "@/lib/brand";

/** The top of a page the customer opens from a link (invoice, sign-off, work package): the business's own logo (D-112), the Patios
 *  one for Quality First Patios, then its name. */
export function BusinessMark({ slug, name }: { slug: string; name: string }) {
  const logo = brandLogo(slug);
  return (
    <div className="cq-brand">
      <Image className="cq-logo" src={logo.src} alt={`${name} logo`} width={logo.width * 4} height={logo.height * 4} priority />
      <div className="cq-biz">{name}</div>
    </div>
  );
}
