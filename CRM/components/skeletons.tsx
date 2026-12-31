/* Skeleton loaders (D-034). One per screen, built from the screen's own layout classes so nothing jumps when the
   real content arrives. Use these (or a new one in this file) wherever content is not ready: never a blank screen. */

import type { CSSProperties, ReactNode } from "react";

/** One grey placeholder block. Sizes are in px, or any CSS length. */
export function Sk({ w, h = 16, r, style }: { w?: number | string; h?: number | string; r?: number | string; style?: CSSProperties }) {
  return <span className="sk" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

function Busy({ children }: { children: ReactNode }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr">Loading…</span>
      {children}
    </div>
  );
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export function HomeSkeleton() {
  return (
    <Busy>
      <div className="home-top">
        <div className="eyebrow"><Sk w={200} h={20} /></div>
        <h1 className="greeting"><Sk w={340} h={38} /></h1>
      </div>

      <h2 className="section-title" style={{ marginTop: 0 }}>Workflow</h2>
      <div className="wf-grid">
        {range(4).map((i) => (
          <div className="wf-card" key={i} style={{ "--bar": "var(--line)" } as CSSProperties}>
            <div className="top"><Sk w={90} h={16} /></div>
            <Sk w={70} h={40} />
            <div className="lbl"><Sk w={120} h={17} /></div>
            <div className="ln"><Sk w="60%" h={14} /></div>
            <div className="ln"><Sk w="50%" h={14} /></div>
          </div>
        ))}
      </div>

      <div className="home-grid">
        <div className="col">
          <h2 className="section-title">My appointments</h2>
          <div className="card">
            <div className="stats">
              {range(5).map((i) => (
                <div className="stat" key={i}>
                  <Sk w={50} h={13} />
                  <Sk w={36} h={30} style={{ marginTop: 6 }} />
                </div>
              ))}
            </div>
            {range(3).map((i) => (
              <div className="appt" key={i}>
                <div className="t"><Sk w="55%" h={16} /><Sk w="35%" h={14} style={{ marginTop: 6 }} /></div>
                <Sk w={84} h={24} r={999} />
                <Sk w={56} h={32} />
              </div>
            ))}
          </div>
        </div>
        <div className="col aside">
          <h2 className="section-title">My messages</h2>
          <div className="card list-card">
            {range(4).map((i) => (
              <div className="msgrow" key={i}>
                <span className="dot-u" />
                <div className="m"><Sk w="45%" h={16} /><Sk w="90%" h={14} style={{ margin: "8px 0" }} /><Sk w={56} h={22} r={999} /></div>
              </div>
            ))}
          </div>
          <h2 className="section-title" style={{ marginTop: 0 }}>Upcoming consultations</h2>
          <div className="card list-card">
            {range(3).map((i) => (
              <div className="task" key={i}><div style={{ flex: 1 }}><Sk w="50%" h={16} /><Sk w="75%" h={13} style={{ marginTop: 6 }} /></div></div>
            ))}
          </div>
        </div>
      </div>
    </Busy>
  );
}

export function ClientsSkeleton() {
  return (
    <Busy>
      <div className="page-head">
        <h1>Clients</h1>
        <div className="actions">
          <Sk w={112} h={38} r={8} />
          <Sk w={152} h={38} r={8} />
        </div>
      </div>

      <div className="kpis">
        {range(3).map((i) => (
          <div className="card kpi" key={i}>
            <div className="h"><Sk w={110} h={18} /></div>
            <div className="s"><Sk w={80} h={13} /></div>
            <div className="n"><Sk w={64} h={30} /></div>
          </div>
        ))}
      </div>

      <div className="list-head"><h2>Filtered clients</h2></div>
      <div className="toolbar">
        <div className="chips"><Sk w={139} h={38} r={999} /><Sk w={190} h={38} r={999} /></div>
        <Sk w={280} h={44} r={8} style={{ maxWidth: "100%" }} />
      </div>

      <div className="table-wrap">
        <table className="table single uniform jb" id="tbl">
          <colgroup>
            <col />
            <col />
            <col />
            <col />
            <col />
          </colgroup>
          <thead>
            <tr><th><div className="name-cell"><Sk w={22} h={22} r={4} />Name</div></th><th>Address</th><th>Tags</th><th>Status</th><th>Last Activity</th></tr>
          </thead>
          <tbody>
            {range(10).map((i) => (
              <tr key={i}>
                <td><div className="name-cell"><Sk w={22} h={22} r={4} /><Sk w="60%" h={16} /></div></td>
                <td><Sk w="85%" h={16} /></td>
                <td><Sk w={80} h={24} r={16} /></td>
                <td><Sk w={64} h={24} r={12} /></td>
                <td><Sk w={50} h={16} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function ClientSkeleton() {
  return (
    <Busy>
      <div className="cj cj-cols">
        <div className="cj-main">
        <div className="cj-top">
          <div className="cj-who"><Sk w={22} h={22} r={11} /><Sk w={70} h={24} r={12} /></div>
          <div className="cj-actions"><Sk w={40} h={40} r={8} /><Sk w={40} h={40} r={8} /><Sk w={98} h={40} r={8} /></div>
        </div>
        <div className="cj-name"><Sk w={420} h={38} /></div>
        <div className="cj-fields">
          <dl>{range(2).map((i) => <div className="f" key={i}><dt><Sk w={90} h={16} /></dt><dd><Sk w="55%" h={16} /></dd></div>)}</dl>
          <dl>{range(3).map((i) => <div className="f" key={i}><dt><Sk w={100} h={16} /></dt><dd><Sk w="50%" h={16} /></dd></div>)}</dl>
        </div>
            <div className="cj-tabs">
              <span className="cj-tab"><Sk w={120} h={18} /></span>
              <span className="cj-tab"><Sk w={100} h={18} /></span>
              <span className="cj-tab"><Sk w={110} h={18} /></span>
            </div>
            <div className="cj-stack">
              {range(3).map((i) => (
                <section className="cj-card" key={i}>
                  <div className="cj-card-head"><Sk w={160} h={24} /><Sk w={40} h={40} r={8} /></div>
                  <div style={{ padding: "0 16px 16px" }}><Sk w="60%" h={16} /><Sk w="30%" h={14} style={{ marginTop: 8 }} /></div>
                </section>
              ))}
            </div>
          </div>
          <aside className="cj-aside">
            <section className="cj-side"><Sk w={90} h={20} /><Sk w={110} h={26} style={{ marginTop: 14 }} /><Sk w={110} h={26} style={{ marginTop: 14 }} /></section>
            <section className="cj-side"><Sk w={60} h={20} /><Sk w={90} h={24} r={12} style={{ marginTop: 14 }} /></section>
            <section className="cj-side"><Sk w={60} h={20} /><Sk h={120} r={8} style={{ marginTop: 14 }} /></section>
          </aside>
        </div>
    </Busy>
  );
}

export function CommunicationSkeleton() {
  return (
    <section className="cj-card" aria-busy="true" aria-label="Loading emails">
      <div className="cj-card-head"><Sk w={72} h={24} /></div>
      {range(4).map((i) => (
        <div className="cj-mail" key={i}>
          <Sk w="48%" h={18} />
          <Sk w="64%" h={14} style={{ marginTop: 8 }} />
          <Sk w="90%" h={14} style={{ marginTop: 8 }} />
        </div>
      ))}
    </section>
  );
}

export function FormSkeleton() {
  // One cell of a joined field group: a short label line inside a 50px box, like the real fields.
  const cell = (key: number, w = 90) => (
    <div className="fl" key={key} style={{ height: 50, padding: "16px 16px 0" }}>
      <Sk w={w} h={14} />
    </div>
  );
  const group = (rows: number[][]) => (
    <div className="jgroup">
      {rows.map((r, i) => (
        <div className={`jrow${r.length > 1 ? " two" : ""}`} key={i}>{r.map((w, j) => cell(j, w))}</div>
      ))}
    </div>
  );
  return (
    <Busy>
      <div className="form-wrap">
        <h1><Sk w={220} h={34} /></h1>
        <section className="fsec">
          <div><Sk w={190} h={20} /><Sk w={230} h={13} style={{ marginTop: 10 }} /><Sk w={180} h={13} style={{ marginTop: 6 }} /></div>
          <div className="fields-col">
            <div className="jwrap"><Sk w={70} h={13} /><Sk w={230} h={44} r={8} /></div>
            {group([[80, 80], [110]])}
            <Sk w={110} h={18} />
            {group([[100]])}
            {group([[60]])}
            <Sk w={70} h={18} />
            {group([[70]])}
          </div>
        </section>
        <section className="fsec">
          <div><Sk w={150} h={20} /><Sk w={220} h={13} style={{ marginTop: 10 }} /></div>
          <div className="fields-col">{group([[70], [70], [40, 40], [70]])}</div>
        </section>
        <section className="fsec">
          <div><Sk w={70} h={20} /><Sk w={190} h={13} style={{ marginTop: 10 }} /></div>
          <div className="fields-col"><div className="jgroup"><div className="fl" style={{ height: 110, padding: "16px 16px 0" }}><Sk w={50} h={14} /></div></div></div>
        </section>
      </div>
    </Busy>
  );
}

export function RequestsSkeleton() {
  return (
    <Busy>
      <div className="page-head">
        <h1>Requests</h1>
        <div className="actions">
          <Sk w={124} h={38} r={8} />
          <Sk w={152} h={38} r={8} />
        </div>
      </div>

      <div className="kpis compact">
        <div className="card kpi">
          <div className="h"><Sk w={90} h={18} /></div>
          <div style={{ display: "grid", gap: 9, marginTop: 16 }}>
            {range(5).map((i) => (<Sk key={i} w={`${62 - i * 6}%`} h={14} />))}
          </div>
        </div>
        {range(2).map((i) => (
          <div className="card kpi" key={i}>
            <div className="h"><Sk w={130} h={18} /></div>
            <div className="s"><Sk w={80} h={13} /></div>
            <div className="n"><Sk w={64} h={30} /></div>
          </div>
        ))}
      </div>

      <div className="list-head"><h2>All requests</h2></div>
      <div className="toolbar">
        <div className="chips"><Sk w={118} h={38} r={999} /><Sk w={150} h={38} r={999} /></div>
        <Sk w={280} h={44} r={8} style={{ maxWidth: "100%" }} />
      </div>

      <div className="table-wrap">
        <table className="table single" id="tbl">
          <colgroup>
            <col style={{ width: "20.5%" }} />
            <col style={{ width: "17.1%" }} />
            <col style={{ width: "21.4%" }} />
            <col style={{ width: "18.8%" }} />
            <col style={{ width: "10.3%" }} />
            <col style={{ width: "11.9%" }} />
          </colgroup>
          <thead>
            <tr><th>Client</th><th>Title</th><th>Property</th><th>Contact</th><th>Requested</th><th className="num">Status</th></tr>
          </thead>
          <tbody>
            {range(10).map((i) => (
              <tr key={i}>
                <td><Sk w="70%" h={16} /></td>
                <td><Sk w="65%" h={16} /></td>
                <td><Sk w="85%" h={16} /></td>
                <td><Sk w="75%" h={16} /></td>
                <td><Sk w={50} h={16} /></td>
                <td className="num"><Sk w={80} h={24} r={999} style={{ marginLeft: "auto" }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function NewRequestSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1><Sk w={200} h={32} /></h1></div>
      <section className="qb-card qb-head">
        <Sk w="100%" h={46} r={8} />
        <div className="qb-headgrid">
          <div className="qb-left"><Sk w="100%" h={46} r={8} /></div>
          <div style={{ display: "grid", gap: 12 }}><Sk w="70%" h={20} /><Sk w="100%" h={40} r={8} /></div>
        </div>
      </section>
      <section className="qb-card"><Sk w={120} h={24} /><Sk w="100%" h={90} r={8} /></section>
      <section className="qb-card"><Sk w={80} h={24} /><Sk w="100%" h={90} r={8} /></section>
    </Busy>
  );
}

export function RequestSkeleton() {
  return (
    <Busy>
      <div className="rq-top"><Sk w={90} h={20} /><Sk w={96} h={24} r={999} /></div>
      <div className="rq-title"><h1><Sk w={360} h={36} /></h1></div>
      <div className="rq-grid">
        <div className="card rq-client">
          <Sk w={140} h={18} />
          <Sk w="80%" h={16} />
          <Sk w="55%" h={16} />
          <Sk w={120} h={16} style={{ marginTop: 10 }} />
          <Sk w={180} h={16} />
        </div>
        <dl className="rq-facts">
          {range(4).map((i) => (
            <div key={i}><dt><Sk w={110} h={16} /></dt><dd><Sk w={150} h={16} /></dd></div>
          ))}
        </dl>
      </div>
    </Busy>
  );
}

/** The Construction tab of a project (D-081): the status line, then the cards. */
export function ConstructionSkeleton() {
  return (
    <Busy>
      <div className="op-body one cn">
        <Sk w="100%" h={46} r={6} />
        {range(4).map((n) => (
          <div key={n} className="card op-card"><Sk w={160} h={22} /><Sk w="90%" h={16} style={{ marginTop: 12 }} /><Sk w="60%" h={16} style={{ marginTop: 6 }} /><Sk w={130} h={40} r={6} style={{ marginTop: 14 }} /></div>
        ))}
      </div>
    </Busy>
  );
}

export function OpportunitySkeleton() {
  return (
    <Busy>
      <div className="op-top"><Sk w={90} h={20} /><Sk w={220} h={38} r={8} /></div>
      <div className="op-title"><h1><Sk w={300} h={36} /></h1><Sk w={90} h={24} r={999} /></div>
      <ol className="op-steps">{range(8).map((n) => <li key={n}><Sk w={28} h={28} r={999} /><Sk w={72} h={12} /></li>)}</ol>
      <div className="op-tabs tabs">{range(5).map((n) => <Sk key={n} w={80} h={20} style={{ margin: "12px 14px" }} />)}</div>
      <div className="op-body">
        <div className="op-col">{range(3).map((n) => <div key={n} className="card op-card"><Sk w={140} h={22} /><Sk w="90%" h={16} style={{ marginTop: 10 }} /><Sk w="60%" h={16} style={{ marginTop: 6 }} /></div>)}</div>
        <div className="op-col"><div className="card op-card"><Sk w={160} h={20} /><Sk w="70%" h={16} style={{ marginTop: 10 }} /></div><div className="card op-card"><Sk w="100%" h={120} /></div></div>
      </div>
    </Busy>
  );
}

/** The project's Site plan tab. */
export function SitePlanSkeleton() {
  return (
    <Busy>
      <div className="sp">
        <div className="sp-head"><div><Sk w={120} h={22} /><Sk w={260} h={14} style={{ marginTop: 8 }} /></div><Sk w={200} h={36} r={8} /></div>
        <div className="sp-body">
          <div className="sp-map"><Sk w="100%" h="auto" r={12} style={{ display: "block", aspectRatio: "1" }} /></div>
          <div className="sp-side">
            <div className="sp-tools">{range(5).map((n) => <Sk key={n} w={80} h={44} r={8} />)}</div>
            <div className="card sp-list"><Sk w={80} h={18} />{range(3).map((n) => <div key={n} className="sp-row"><Sk w={36} h={36} r={6} /><Sk w="100%" h={36} r={6} /><Sk w={70} h={16} /></div>)}</div>
          </div>
        </div>
      </div>
    </Busy>
  );
}

/** An area's photos on the Site plan tab (D-230) while they load: the strip's tiles and the Generate with AI button. */
export function SitePlanPhotosSkeleton() {
  return (
    <Busy>
      <div className="spp">
        <div className="vz-photos">{range(2).map((n) => <span key={n} className="vz-photo sk" />)}</div>
        <Sk w={150} h={32} r={8} />
      </div>
    </Busy>
  );
}

/** The site plan grid's Missing box (D-232) while the visit's places load: its heading and two entries, in the box's own layout. */
export function SitePlanMissingSkeleton() {
  return (
    <Busy>
      <section className="spm open">
        <div className="spm-head"><Sk w={70} h={14} /></div>
        <div className="spm-inner">{range(2).map((n) => <Sk key={n} w="100%" h={28} r={6} style={{ marginTop: 6 }} />)}</div>
      </section>
    </Busy>
  );
}

/** The plan sheet (D-218, D-219): its first page, the landscape map and the title column with a schedule, in the sheet's own layout. */
export function SitePlanSheetSkeleton() {
  return (
    <Busy>
      <div className="sps-pages">
        <div className="sps">
          <div className="sps-main">
            <Sk w="100%" h="auto" r={4} style={{ display: "block", aspectRatio: "4 / 3" }} />
          </div>
          <div className="sps-title">
            <div className="cq-brand"><Sk w={64} h={44} /><Sk w={120} h={16} /></div>
            <div className="sps-block sps-heading"><Sk w={180} h={16} style={{ margin: "auto" }} /><Sk w={130} h={24} style={{ margin: "auto" }} /></div>
            <div className="sps-sched-wrap"><Sk w={160} h={14} />{range(3).map((n) => <Sk key={n} w="100%" h={30} r={2} />)}</div>
          </div>
        </div>
      </div>
    </Busy>
  );
}

/** The Stock page; `bare` is the part under its heading and tabs. */
export function StockSkeleton({ bare = false }: { bare?: boolean }) {
  return (
    <Busy>
      {!bare && (
        <>
          <div className="page-head"><h1>Stock</h1></div>
          <div className="tabs st-tabs"><Sk w={80} h={20} style={{ margin: "12px 14px" }} /><Sk w={70} h={20} style={{ margin: "12px 14px" }} /></div>
        </>
      )}
      <div className="toolbar st-stockbar"><div className="chips"><Sk w={190} h={40} r={999} /></div><div className="searchbox"><Sk w={240} h={40} r={8} /></div></div>
      <div className="table-wrap">{range(6).map((n) => <div key={n} style={{ padding: "16px 12px" }}><Sk w="100%" h={20} /></div>)}</div>
    </Busy>
  );
}

export function DisclaimersSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Disclaimers</h1></div>
      <ul className="dc-list">
        {range(4).map((n) => (
          <li key={n} className="card dc-item">
            <div className="dc-body"><Sk w="30%" h={20} style={{ marginBottom: 10 }} /><Sk w="90%" h={14} /><Sk w="70%" h={14} style={{ marginTop: 6 }} /></div>
            <div className="dc-actions"><Sk w={64} h={36} /><Sk w={72} h={36} /></div>
          </li>
        ))}
      </ul>
    </Busy>
  );
}

export function SitePlanItemsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Site plan items</h1><div className="spi-head-actions"><Sk w={130} h={38} r={8} /><Sk w={110} h={38} r={8} /></div></div>
      <div className="table-wrap">
        {range(8).map((n) => (
          <div key={n} className="spi-sk"><Sk w={36} h={36} r="50%" /><Sk w="100%" h={20} /></div>
        ))}
      </div>
    </Busy>
  );
}

export function AiPicturesSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>AI pictures</h1><Sk w={110} h={38} r={8} /></div>
      <div className="card aip-card"><Sk w={160} h={20} /><Sk w="100%" h={44} style={{ marginTop: 12 }} /></div>
      <div className="table-wrap">
        {range(8).map((n) => (
          <div key={n} className="spi-sk"><Sk w={44} h={44} r={8} /><Sk w="100%" h={20} /></div>
        ))}
      </div>
    </Busy>
  );
}

export function ClientActivitySkeleton() {
  return (
    <section className="card op-card" role="status" aria-busy="true">
      <span className="sr">Loading…</span>
      <h2>Activity history</h2>
      <ul className="op-tl">
        {range(5).map((n) => (
          <li key={n}><i style={{ background: "transparent" }} /><span><Sk w={`${55 + n * 6}%`} h={16} /><Sk w="30%" h={12} style={{ marginTop: 6 }} /></span></li>
        ))}
      </ul>
    </section>
  );
}

export function BusinessesSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Businesses</h1></div>
      <Sk w="70%" h={18} style={{ marginBottom: 22 }} />
      {range(3).map((b) => (
        <div key={b} className="card bz-one">
          <div className="bz-head"><Sk w={78} h={60} /><Sk w={220} h={20} /></div>
          <div className="bz-fields">{range(3).map((n) => <Sk key={n} h={52} r={8} />)}</div>
        </div>
      ))}
    </Busy>
  );
}

export function AutomationsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Automations</h1></div>
      <Sk w="60%" h={18} style={{ marginBottom: 22 }} />
      {["Quotes", "Requests"].map((g, i) => (
        <section key={g} className="au-group">
          <h2>{g}</h2>
          <div className="au-cards">
            {range(i === 0 ? 3 : 1).map((n) => (
              <div key={n} className="au-card"><Sk w={60} h={24} /><Sk w="80%" h={20} /><Sk w="55%" h={20} /></div>
            ))}
          </div>
        </section>
      ))}
    </Busy>
  );
}

export function CalendarSettingsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>My calendar</h1></div>
      <Sk w="62%" h={18} style={{ marginBottom: 22 }} />
      <div className="card mc-card">
        <Sk w={220} h={24} />
        <Sk w="80%" h={16} style={{ margin: "14px 0" }} />
        <Sk w={190} h={38} r={8} />
      </div>
    </Busy>
  );
}

export function ZohoSettingsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>My Zoho</h1></div>
      <Sk w="62%" h={18} style={{ marginBottom: 22 }} />
      {[0, 1, 2].map((i) => (
        <div key={i} className="card mc-card">
          <Sk w={200} h={24} />
          <Sk w="70%" h={16} style={{ margin: "14px 0" }} />
        </div>
      ))}
      <Sk w={120} h={38} r={8} />
    </Busy>
  );
}

export function QuickBooksSettingsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>QuickBooks</h1></div>
      <Sk w="62%" h={18} style={{ marginBottom: 22 }} />
      <div className="card mc-card">
        <Sk w={200} h={24} />
        <Sk w={130} h={24} r={999} style={{ margin: "12px 0" }} />
        <Sk w="70%" h={16} style={{ marginBottom: 12 }} />
        <Sk w={190} h={40} r={8} />
      </div>
    </Busy>
  );
}

export function UsersSkeleton() {
  return (
    <Busy>
      <div className="page-head">
        <h1>Manage team</h1>
      </div>
      <Sk h={52} r={10} />
      <div className="team-count-row"><h3 className="team-count"><Sk w={160} h={18} /></h3><Sk w={170} h={40} r={8} /></div>
      <div className="table-card">
        <div className="table-wrap">
          <table className="table team-table">
            <colgroup>
              <col style={{ width: "24.5%" }} />
              <col style={{ width: "14.9%" }} />
              <col style={{ width: "24.5%" }} />
              <col style={{ width: "18.1%" }} />
              <col style={{ width: "11.7%" }} />
              <col style={{ width: "6.3%" }} />
            </colgroup>
            <thead>
              <tr><th>Name</th><th>Role</th><th>Businesses</th><th>Last Active</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {range(4).map((i) => (
                <tr key={i}>
                  <td><div className="member"><Sk w={34} h={34} r={999} /><Sk w="60%" h={16} /></div></td>
                  <td><Sk w="60%" h={16} /></td>
                  <td><Sk w="75%" h={16} /></td>
                  <td><Sk w="80%" h={16} /></td>
                  <td><Sk w={74} h={22} r={999} /></td>
                  <td><Sk w={28} h={28} r={8} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="team-foot"><Sk w={160} h={16} /><Sk w={260} h={42} r={8} /></div>
      </div>
    </Busy>
  );
}

/** The Quotes list (D-056): the same layout as the page, with the four figure cards. */
export function QuotesSkeleton() {
  return (
    <Busy>
      <div className="page-head">
        <h1>Quotes</h1>
        <div className="actions">
          <Sk w={110} h={38} r={8} />
          <Sk w={152} h={38} r={8} />
        </div>
      </div>

      <div className="kpis compact four">
        <div className="card kpi">
          <div className="h"><Sk w={90} h={18} /></div>
          <div style={{ display: "grid", gap: 9, marginTop: 16 }}>
            {range(4).map((i) => (<Sk key={i} w={`${72 - i * 6}%`} h={14} />))}
          </div>
        </div>
        {range(3).map((i) => (
          <div className="card kpi" key={i}>
            <div className="h"><Sk w={130} h={18} /></div>
            <div className="s"><Sk w={80} h={13} /></div>
            <div className="n"><Sk w={64} h={30} /></div>
          </div>
        ))}
      </div>

      <div className="list-head"><h2>All quotes</h2></div>
      <div className="toolbar">
        <div className="chips"><Sk w={118} h={38} r={999} /><Sk w={150} h={38} r={999} /><Sk w={170} h={38} r={999} /></div>
        <Sk w={280} h={44} r={8} style={{ maxWidth: "100%" }} />
      </div>

      <div className="table-wrap">
        <table className="table single" id="tbl">
          <colgroup>
            <col style={{ width: "21.0%" }} />
            <col style={{ width: "21.8%" }} />
            <col style={{ width: "23.5%" }} />
            <col style={{ width: "10.9%" }} />
            <col style={{ width: "12.6%" }} />
            <col style={{ width: "10.2%" }} />
          </colgroup>
          <thead>
            <tr><th>Client</th><th>Quote number</th><th>Property</th><th>Created</th><th>Status</th><th className="num">Total</th></tr>
          </thead>
          <tbody>
            {range(8).map((i) => (
              <tr key={i}>
                <td><Sk w="70%" h={16} /></td>
                <td><Sk w="65%" h={16} /></td>
                <td><Sk w="85%" h={16} /></td>
                <td><Sk w={80} h={16} /></td>
                <td><Sk w={96} h={24} r={999} /></td>
                <td className="num"><Sk w={70} h={16} style={{ marginLeft: "auto" }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

/** One quote (D-056): the head, the client and facts, a few sections and the notes column. */
export function QuoteSkeleton() {
  return (
    <Busy>
      <div className="quote-shell">
        <div className="quote-scroll">
          <div className="quote-head">
            <div className="qh-row">
              <div className="who"><Sk w={96} h={22} r={999} /></div>
              <div className="qh-actions"><Sk w={40} h={40} r={8} /><Sk w={92} h={40} r={8} /><Sk w={210} h={40} r={8} /></div>
            </div>
            <div className="quote-title-row"><h1><Sk w={420} h={36} /></h1></div>
          </div>
          <div className="main-col">
          <div className="quote-top">
            <section className="card quote-client">
              <Sk w="70%" h={22} />
              <Sk w={110} h={14} style={{ marginTop: 18 }} />
              <Sk w="60%" h={16} style={{ marginTop: 8 }} />
              <Sk w="50%" h={16} style={{ marginTop: 6 }} />
              <Sk w="45%" h={16} style={{ marginTop: 18 }} />
            </section>
            <dl className="quote-facts">
              {range(7).map((i) => (
                <div className="f" key={i}><dt><Sk w={90} h={16} /></dt><dd><Sk w="45%" h={16} /></dd></div>
              ))}
            </dl>
          </div>
          {range(2).map((i) => (
            <section className="card panel quote-section" key={i}>
              <div className="ph"><Sk w={190} h={24} /></div>
              <div className="qs-body">
                <Sk h={i === 0 ? 220 : 90} r={10} />
                <Sk w="40%" h={18} style={{ marginTop: 16 }} />
                <Sk w="70%" h={14} style={{ marginTop: 8 }} />
              </div>
            </section>
          ))}
          </div>
        </div>
        <aside className="quote-side" aria-hidden="true">
          <div className="quote-side-inner">
            <section className="card quote-notes">
              <Sk w={80} h={24} />
              <Sk w="60%" h={16} style={{ marginTop: 18 }} />
              <Sk w="85%" h={14} style={{ marginTop: 10 }} />
              <Sk w={64} h={64} r={8} style={{ marginTop: 12 }} />
            </section>
          </div>
        </aside>
      </div>
    </Busy>
  );
}

/* Pipeline (D-061): shaped from the real board's own classes so nothing jumps when the data arrives. */
export function PipelineBoardSkeleton() {
  return (
    <Busy>
      <div className="pl-tab">
        <div className="pl-bar">
          <div className="chips">
            {[150, 44, 140, 150, 130].map((w, i) => (<Sk key={i} w={w} h={38} r={999} />))}
          </div>
          <Sk w={280} h={44} r={8} />
        </div>
        <div className="pl-boardwrap">
          <div className="pl-board">
            {[3, 4, 2].map((cols, g) => (
              <section key={g} className="pl-group">
                <div className="pl-rail"><Sk w={22} h={22} r={999} /><Sk w={16} h={90} /></div>
                <div className="pl-cols">
                  {range(cols).map((i) => (
                    <div key={i} className="pl-col">
                      <div className="pl-colhead"><Sk w="70%" h={16} /><div className="pl-colstat"><Sk w={26} h={22} r={999} /><Sk w={36} h={14} /></div></div>
                      <div className="pl-colbody">
                        {i < 2 && (
                          <div className="pl-card" style={{ cursor: "default" }}>
                            <Sk w="80%" h={14} />
                            <div style={{ height: 8 }} />
                            <Sk w="55%" h={13} />
                            <div style={{ height: 8 }} />
                            <Sk w="65%" h={13} />
                            <div style={{ height: 12 }} />
                            <div className="pl-cardfoot"><Sk w={34} h={20} r={999} /><Sk w={50} h={14} /></div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </Busy>
  );
}

/** Preplanning and Construction: one rail and a row of stage columns, no Sales Outcomes tab. */
export function PipelineListSkeleton() {
  return (
    <Busy>
      <div className="pl-tab">
        <div className="pl-bar">
          <div className="chips">
            {[150, 44, 140, 150, 130].map((w, i) => (<Sk key={i} w={w} h={38} r={999} />))}
          </div>
          <Sk w={360} h={44} r={8} />
        </div>
        <div className="pl-list">
          <table className="table single">
            <colgroup>
              <col style={{ width: 280 }} /><col style={{ width: 190 }} /><col style={{ width: 240 }} /><col style={{ width: 160 }} /><col style={{ width: 100 }} /><col style={{ width: 110 }} /><col style={{ width: 52 }} />
            </colgroup>
            <tbody>
              {range(8).map((n) => (
                <tr key={n}>{[200, 120, 160, 100, 40, 60, 20].map((w, i) => (<td key={i}><Sk w={w} h={16} /></td>))}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Busy>
  );
}

export function WorkPipelineBoardSkeleton() {
  return (
    <Busy>
      <div className="pl-tab">
        <div className="pl-bar">
          <div className="chips">
            {[150, 44, 140, 150, 130].map((w, i) => (<Sk key={i} w={w} h={38} r={999} />))}
          </div>
          <Sk w={280} h={44} r={8} />
        </div>
        <div className="pl-boardwrap">
          <div className="pl-board work">
            <section className="pl-group">
              <div className="pl-rail"><Sk w={22} h={22} r={999} /><Sk w={16} h={110} /></div>
              <div className="pl-cols">
                {range(4).map((i) => (
                  <div key={i} className="pl-col">
                    <div className="pl-colhead"><Sk w="80%" h={16} /><div className="pl-colstat"><Sk w={26} h={22} r={999} /><Sk w={36} h={14} /></div></div>
                    <div className="pl-colbody">
                      {i === 0 && (
                        <div className="pl-card" style={{ cursor: "default" }}>
                          <Sk w="80%" h={14} />
                          <div style={{ height: 8 }} />
                          <Sk w="55%" h={13} />
                          <div style={{ height: 8 }} />
                          <Sk w="65%" h={13} />
                          <div style={{ height: 12 }} />
                          <div className="pl-cardfoot"><Sk w={34} h={20} r={999} /><Sk w={50} h={14} /></div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </Busy>
  );
}

export function WorkPipelineSkeleton() {
  return (
    <Busy>
      <div className="pl">
        <div className="pl-top">
          <div className="pl-tabs"><Sk w={120} h={20} /></div>
        </div>
        <div className="pl-content"><WorkPipelineBoardSkeleton /></div>
      </div>
    </Busy>
  );
}

export function PipelineSkeleton() {
  return (
    <Busy>
      <div className="pl">
        <div className="pl-top">
          <div className="pl-tabs"><Sk w={70} h={20} /><Sk w={110} h={20} /></div>
        </div>
        <div className="pl-actionrow"><div className="pl-actions"><Sk w={110} h={38} r={8} /><Sk w={130} h={38} r={8} /></div></div>
        <div className="pl-content"><PipelineBoardSkeleton /></div>
      </div>
    </Busy>
  );
}

export function PipelineTasksSkeleton() {
  return (
    <Busy>
      <div className="pl-taskspage">
        <Sk w={110} h={24} />
        <div className="pl-taskbar">
          <div className="chips">{[70, 100, 90, 110].map((w, i) => (<Sk key={i} w={w} h={38} r={999} />))}</div>
          <Sk w={150} h={38} r={999} />
        </div>
        <div className="table-wrap">
          <table className="table single pl-tasktable">
            <colgroup><col style={{ width: 44 }} /><col style={{ width: "17%" }} /><col style={{ width: "24%" }} /><col style={{ width: "18%" }} /><col style={{ width: 120 }} /><col style={{ width: "14%" }} /><col style={{ width: 88 }} /></colgroup>
            <thead><tr><th /><th>Task</th><th>Description</th><th>Project</th><th>Due</th><th>Assignee</th><th /></tr></thead>
            <tbody>
              {range(3).map((i) => (
                <tr key={i}><td><Sk w={16} h={16} /></td><td><Sk w="70%" h={14} /></td><td><Sk w="80%" h={14} /></td><td><Sk w="60%" h={14} /></td><td><Sk w={80} h={14} /></td><td><Sk w="60%" h={14} /></td><td /></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Busy>
  );
}

export function PipelineOutcomesSkeleton() {
  return (
    <Busy>
      <div className="pl-outcomes">
        <div className="chips" style={{ marginBottom: 16 }}><Sk w={130} h={38} r={999} /><Sk w={210} h={38} r={999} /></div>
        <div className="table-wrap">
          <table className="table single">
            <colgroup><col style={{ width: "34%" }} /><col style={{ width: "26%" }} /><col style={{ width: "13%" }} /><col style={{ width: "13%" }} /><col style={{ width: "14%" }} /></colgroup>
            <thead><tr><th>Title</th><th>Name</th><th>Created On</th><th>Won On</th><th className="num">Total</th></tr></thead>
            <tbody>
              {range(3).map((i) => (
                <tr key={i}><td><Sk w="70%" h={14} /></td><td><Sk w="60%" h={14} /></td><td><Sk w={80} h={14} /></td><td><Sk w={80} h={14} /></td><td className="num"><Sk w={64} h={14} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Busy>
  );
}

export function PipelineEditSkeleton() {
  return (
    <Busy>
      <div className="pl-edit">
        <div className="pl-editbar"><Sk w={120} h={18} /></div>
        <Sk w={220} h={36} style={{ margin: "14px 0 20px" }} />
        <div className="pl-editgroups">
          {[4, 4].map((n, g) => (
            <section key={g} className="pl-editgroup">
              <header><Sk w={100} h={22} /></header>
              <div className="pl-editcols">{range(n).map((i) => (<div key={i} className="pl-editcol"><Sk w="60%" h={16} /><div style={{ height: 14 }} /><Sk w="100%" h={80} /></div>))}</div>
            </section>
          ))}
        </div>
      </div>
    </Busy>
  );
}

export function TasksSkeleton() {
  return (
    <Busy>
      <div className="tasks-route">
        <div className="page-head"><h1>Tasks</h1></div>
        <PipelineTasksSkeleton />
      </div>
    </Busy>
  );
}

/* Schedule (D-062): the header and a week grid, from the real calendar's own classes. */
export function ScheduleSkeleton() {
  return (
    <Busy>
      <div className="sc">
        <div className="sc-bar">
          <div className="sc-nav">
            <div className="sc-head">
              <Sk w={150} h={30} />
              <Sk w={110} h={38} r={8} />
            </div>
            <div className="sc-strip">
              <Sk w={36} h={38} r={8} />
              <Sk w={36} h={38} r={8} />
              <Sk w={64} h={38} r={8} />
              {[100, 110].map((w, i) => (<Sk key={i} w={w} h={38} r={999} />))}
              <div className="sc-tools"><Sk w={190} h={38} r={8} /><Sk w={80} h={38} r={8} /></div>
            </div>
          </div>
        </div>
        <div className="sc-main">
          <div className="sc-grid week">
            <div className="sc-headrow"><div className="sc-gutter" />{range(7).map((i) => (<div key={i} className="sc-colhead"><Sk w={64} h={24} r={999} /></div>))}</div>
            <div className="sc-scroll">
              <div className="sc-body" style={{ height: 560 }}>
                <div className="sc-gutter sc-hours" />
                {range(7).map((i) => (<div key={i} className="sc-colbody">{i % 2 === 0 && <Sk w="88%" h={52} style={{ margin: "120px 6px 0" }} />}</div>))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Busy>
  );
}

/* The quote builder (D-063): the header, the introduction and a line or two, from the builder's own classes. */
export function QuoteBuilderSkeleton() {
  return (
    <Busy>
      <div className="qb">
        <div className="qb-top"><Sk w={190} h={32} /></div>
        <section className="qb-card"><Sk w="100%" h={46} /><div style={{ height: 14 }} /><Sk w="55%" h={46} /></section>
        <section className="qb-card"><Sk w={140} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={90} /></section>
        <section className="qb-card"><Sk w={160} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={46} /><div style={{ height: 10 }} /><Sk w="100%" h={90} /></section>
      </div>
    </Busy>
  );
}

/* The client's quote page (D-063). */
export function ClientSignoffSkeleton() {
  return (
    <Busy>
      <main className="cq">
        <header className="cq-head"><div className="cq-brand"><Sk w={64} h={44} /><Sk w={140} h={16} /></div><Sk w="60%" h={30} /><div style={{ height: 8 }} /><Sk w="80%" h={14} /></header>
        <section className="cq-card"><Sk w="40%" h={18} /><Sk w="100%" h={14} /><Sk w="90%" h={14} /></section>
        <section className="cq-card"><Sk w="50%" h={20} /><Sk w="100%" h={44} /><Sk w="100%" h={44} /></section>
      </main>
    </Busy>
  );
}

export function WorkPackageSkeleton() {
  return (
    <Busy>
      <main className="cq">
        <header className="cq-head"><div className="cq-brand"><Sk w={64} h={44} /><Sk w={140} h={16} /></div><Sk w="60%" h={30} /><div style={{ height: 8 }} /><Sk w="80%" h={14} /></header>
        <section className="cq-card"><Sk w="40%" h={18} /><Sk w="100%" h={14} /><Sk w="90%" h={14} /></section>
        <section className="cq-card"><Sk w="30%" h={18} /><Sk w="100%" h={40} /><Sk w="100%" h={40} /></section>
      </main>
    </Busy>
  );
}

export function ClientQuoteSkeleton() {
  return (
    <Busy>
      <main className="cq">
        <header className="cq-head"><Sk w={140} h={16} /><div style={{ height: 8 }} /><Sk w="70%" h={30} /><div style={{ height: 8 }} /><Sk w={120} h={14} /></header>
        <section className="cq-card"><Sk w="40%" h={18} /><Sk w="100%" h={14} /><Sk w="90%" h={14} /></section>
        <section className="cq-card"><Sk w="50%" h={20} /><Sk w="100%" h={56} /><Sk w="100%" h={56} /></section>
      </main>
    </Busy>
  );
}

/* ---- Finance (PRD 5.1 and 5.2, design 2026-11-18-finance) ---- */

export function InvoicesSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Invoices</h1><div className="actions"><Sk w={130} h={38} r={8} /></div></div>
      <div className="kpis compact four">
        <div className="card kpi">
          <div className="h"><Sk w={90} h={18} /></div>
          <div style={{ display: "grid", gap: 9, marginTop: 16 }}>{range(3).map((i) => (<Sk key={i} w={`${80 - i * 8}%`} h={14} />))}</div>
        </div>
        {range(3).map((i) => (
          <div className="card kpi" key={i}><div className="h"><Sk w={130} h={18} /></div><div className="s"><Sk w={80} h={13} /></div><div className="n"><Sk w={64} h={30} /></div></div>
        ))}
      </div>
      <div className="list-head"><h2>All invoices</h2></div>
      <div className="toolbar"><div className="chips"><Sk w={140} h={38} r={999} /><Sk w={120} h={38} r={999} /></div><Sk w={280} h={44} r={8} style={{ maxWidth: "100%" }} /></div>
      <div className="table-wrap">
        <table className="table single" id="tbl">
          <colgroup><col style={{ width: "20.7%" }} /><col style={{ width: "11.2%" }} /><col style={{ width: "11.2%" }} /><col style={{ width: "22.4%" }} /><col style={{ width: "13.8%" }} /><col style={{ width: "10.3%" }} /><col style={{ width: "10.4%" }} /></colgroup>
          <thead><tr><th>Client</th><th>Invoice number</th><th>Due date</th><th>Subject</th><th>Status</th><th className="num">Total</th><th className="num">Balance</th></tr></thead>
          <tbody>
            {range(8).map((i) => (
              <tr key={i}>
                <td><Sk w="70%" h={16} /></td><td><Sk w={50} h={16} /></td><td><Sk w={80} h={16} /></td><td><Sk w="80%" h={16} /></td><td><Sk w={110} h={24} r={999} /></td>
                <td className="num"><Sk w={70} h={16} style={{ marginLeft: "auto" }} /></td><td className="num"><Sk w={70} h={16} style={{ marginLeft: "auto" }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function JobsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Jobs</h1><div className="actions"><Sk w={110} h={38} r={8} /><Sk w={140} h={38} r={8} /></div></div>
      <div className="kpis compact four">
        <div className="card kpi">
          <div className="h"><Sk w={90} h={18} /></div>
          <div style={{ display: "grid", gap: 9, marginTop: 16 }}>{range(4).map((i) => (<Sk key={i} w={`${84 - i * 6}%`} h={14} />))}</div>
        </div>
        {range(2).map((i) => (
          <div className="card kpi" key={i}><div className="h"><Sk w={130} h={18} /></div><div className="s"><Sk w={80} h={13} /></div><div className="n"><Sk w={64} h={30} /></div></div>
        ))}
      </div>
      <div className="list-head"><h2>All jobs</h2></div>
      <div className="toolbar"><div className="chips"><Sk w={140} h={38} r={999} /><Sk w={140} h={38} r={999} /></div><Sk w={280} h={44} r={8} style={{ maxWidth: "100%" }} /></div>
      <div className="table-wrap">
        <table className="table stack" id="tbl">
          <colgroup><col style={{ width: "18.3%" }} /><col style={{ width: "17.4%" }} /><col style={{ width: "25.7%" }} /><col style={{ width: "11.9%" }} /><col style={{ width: "15.6%" }} /><col style={{ width: "11.1%" }} /></colgroup>
          <thead><tr><th>Client</th><th>Job number</th><th>Property</th><th>Schedule</th><th>Status</th><th className="num">Total</th></tr></thead>
          <tbody>
            {range(8).map((i) => (
              <tr key={i}>
                <td><Sk w="70%" h={16} /></td><td><Sk w={90} h={16} /></td><td><Sk w="80%" h={16} /></td><td><Sk w={80} h={16} /></td><td><Sk w={110} h={24} r={999} /></td>
                <td className="num"><Sk w={70} h={16} style={{ marginLeft: "auto" }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function JobSkeleton() {
  return (
    <Busy>
      <div className="op-top"><Sk w={90} h={20} /><div className="op-actions"><Sk w={44} h={38} r={8} /><Sk w={96} h={38} r={8} /></div></div>
      <div className="op-title"><Sk w={90} h={26} r={999} /><Sk w={260} h={32} /></div>
      <div className="op-body">
        <div className="op-col">
          <section className="card op-card"><Sk w="40%" h={20} /><div style={{ height: 12 }} /><Sk w="70%" h={14} /><div style={{ height: 8 }} /><Sk w="55%" h={14} /></section>
          <section className="card op-card"><Sk w={160} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={90} /></section>
          <section className="card op-card"><Sk w={120} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={50} /></section>
          <section className="card op-card"><Sk w={160} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={110} /></section>
        </div>
        <div className="op-col">
          <section className="card op-card"><Sk w={180} h={22} /><div style={{ height: 14 }} /><Sk w={120} h={34} /><div style={{ height: 14 }} /><Sk w="100%" h={90} /></section>
          <section className="card op-card"><Sk w={90} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={120} /></section>
        </div>
      </div>
    </Busy>
  );
}

export function SuppliersSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Suppliers</h1><Sk w={130} h={38} r={8} /></div>
      <div className="toolbar"><Sk w={300} h={44} r={8} style={{ maxWidth: "100%" }} /></div>
      <div className="table-wrap">
        <table className="table single cat-table">
          <colgroup><col style={{ width: "24%" }} /><col /><col style={{ width: 140 }} /><col style={{ width: 120 }} /><col style={{ width: 100 }} /><col style={{ width: 110 }} /><col style={{ width: 90 }} /></colgroup>
          <thead><tr><th>Name</th><th>Supplies</th><th>Phone</th><th>How to order</th><th className="num">Lead time</th><th className="num">Minimum</th><th>Active</th></tr></thead>
          <tbody>
            {range(8).map((i) => (
              <tr key={i}><td><Sk w="85%" h={16} /></td><td><Sk w="80%" h={16} /></td><td><Sk w={100} h={16} /></td><td><Sk w={60} h={16} /></td><td><Sk w={40} h={16} /></td><td><Sk w={60} h={16} /></td><td><Sk w={30} h={16} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function CatalogueSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Products &amp; services</h1><div className="actions"><Sk w={100} h={38} r={8} /><Sk w={140} h={38} r={8} /></div></div>
      <div className="toolbar"><Sk w={190} h={40} r={999} /><Sk w={280} h={44} r={8} style={{ maxWidth: "100%" }} /></div>
      <div className="table-wrap">
        <table className="table cat-table stack">
          <colgroup><col style={{ width: "34%" }} /><col style={{ width: "18%" }} /><col /><col style={{ width: 120 }} /></colgroup>
          <thead><tr><th>Name</th><th>Product type</th><th>Description</th><th>Type</th></tr></thead>
          <tbody>
            {range(8).map((i) => (
              <tr key={i}><td><Sk w="85%" h={16} /></td><td><Sk w="70%" h={16} /></td><td><Sk w="80%" h={16} /></td><td><Sk w={60} h={16} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function MessagesSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Messages</h1><Sk w={140} h={38} r={8} /></div>
      <div className="msg-grid">
        <div className="card msg-list">
          <Sk w="100%" h={40} r={8} style={{ margin: "12px" }} />
          {range(5).map((i) => (<div key={i} style={{ padding: "10px 14px", display: "grid", gap: 6 }}><Sk w="50%" h={16} /><Sk w="85%" h={13} /></div>))}
        </div>
        <div className="card msg-thread"><div className="msg-scroll"><Sk w="55%" h={46} r={14} /><Sk w="45%" h={46} r={14} style={{ marginLeft: "auto" }} /><Sk w="60%" h={46} r={14} /></div></div>
      </div>
    </Busy>
  );
}

/** The Messages page with its Email tab (loading.tsx). */
export function EmailSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Messages</h1></div>
      <div className="tabs msg-tabs"><span className="tab active">Email</span><span className="tab" aria-disabled="true">Texts</span><span className="tab" aria-disabled="true">WhatsApp</span></div>
      <EmailGridSkeleton bare />
    </Busy>
  );
}

/** The Email tab's three columns while the connection, folders, list and message load. */
export function EmailGridSkeleton({ bare }: { bare?: boolean }) {
  const grid = (
    <div className="em">
      <div className="em-grid">
        <div className="card em-folders"><Sk w="100%" h={40} r={8} />{range(5).map((i) => <Sk key={i} w="70%" h={16} style={{ margin: "10px 12px" }} />)}</div>
        <div className="card em-list"><div className="em-list-head"><Sk w="100%" h={44} r={8} /></div><EmailListRowsSkeleton bare /></div>
        <div className="card em-read"><EmailReadSkeleton bare /></div>
      </div>
    </div>
  );
  return bare ? grid : <Busy>{grid}</Busy>;
}

export function EmailListRowsSkeleton({ bare }: { bare?: boolean }) {
  const rows = (
    <ul className="em-rows">
      {range(7).map((i) => (<li key={i}><div className="em-row" style={{ cursor: "default" }}><span className="em-row-top"><Sk w="45%" h={15} /><Sk w={44} h={13} /></span><Sk w="75%" h={14} /><Sk w="90%" h={13} /></div></li>))}
    </ul>
  );
  return bare ? rows : <Busy>{rows}</Busy>;
}

export function EmailReadSkeleton({ bare }: { bare?: boolean }) {
  const body = (
    <div className="em-read-sk">
      <Sk w="60%" h={26} />
      <div style={{ display: "flex", gap: 8, margin: "14px 0 22px" }}>{range(4).map((i) => <Sk key={i} w={80} h={36} r={8} />)}</div>
      <Sk w="40%" h={15} /><Sk w="55%" h={13} style={{ margin: "8px 0 20px" }} />
      {range(5).map((i) => <Sk key={i} w={`${90 - i * 9}%`} h={14} style={{ marginBottom: 10 }} />)}
    </div>
  );
  return bare ? body : <Busy>{body}</Busy>;
}

export function InvoiceFormSkeleton() {
  return (
    <Busy>
      <div className="qb">
        <div className="qb-top"><Sk w={200} h={32} /></div>
        <section className="qb-card"><Sk w="100%" h={46} /><div style={{ height: 14 }} /><Sk w="55%" h={46} /></section>
        <section className="qb-card"><Sk w={160} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={46} /><div style={{ height: 10 }} /><Sk w="100%" h={90} /></section>
        <section className="qb-card"><Sk w="40%" h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={120} /></section>
      </div>
    </Busy>
  );
}

export function InvoiceSkeleton() {
  return (
    <Busy>
      <div className="quote-shell">
        <div className="quote-scroll">
          <div className="quote-head">
            <div className="qh-row"><div className="who"><Sk w={110} h={22} r={999} /></div><div className="qh-actions"><Sk w={40} h={40} r={8} /><Sk w={150} h={40} r={8} /><Sk w={92} h={40} r={8} /></div></div>
            <div className="quote-title-row"><h1><Sk w={360} h={36} /></h1></div>
          </div>
          <div className="main-col">
            <div className="quote-top">
              <section className="card quote-client"><Sk w="70%" h={22} /><Sk w={110} h={14} style={{ marginTop: 18 }} /><Sk w="60%" h={16} style={{ marginTop: 8 }} /><Sk w="45%" h={16} style={{ marginTop: 18 }} /></section>
              <dl className="quote-facts">{range(6).map((i) => (<div className="f" key={i}><dt><Sk w={90} h={16} /></dt><dd><Sk w="45%" h={16} /></dd></div>))}</dl>
            </div>
            <section className="card panel quote-section"><div className="ph"><Sk w={190} h={24} /></div><div className="qs-body"><Sk h={150} r={10} /></div></section>
          </div>
        </div>
        <aside className="quote-side" aria-hidden="true"><div className="quote-side-inner"><section className="card quote-notes"><Sk w={80} h={24} /><Sk w="85%" h={14} style={{ marginTop: 14 }} /></section></div></aside>
      </div>
    </Busy>
  );
}

export function PaymentsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Payments</h1><div className="actions"><Sk w={150} h={38} r={8} /></div></div>
      <div className="kpis compact four">
        {range(2).map((i) => (<div className="card kpi" key={i}><div className="h"><Sk w={150} h={18} /></div><div className="s"><Sk w={80} h={13} /></div><div className="n"><Sk w={64} h={30} /></div></div>))}
      </div>
      <div className="list-head"><h2>All payments</h2></div>
      <div className="toolbar"><div className="chips"><Sk w={118} h={38} r={999} /><Sk w={130} h={38} r={999} /><Sk w={120} h={38} r={999} /></div><Sk w={280} h={44} r={8} style={{ maxWidth: "100%" }} /></div>
      <div className="table-wrap">
        <table className="table single" id="tbl">
          <colgroup><col style={{ width: "32.3%" }} /><col style={{ width: "16.1%" }} /><col style={{ width: "17.2%" }} /><col style={{ width: "18.3%" }} /><col style={{ width: "16.1%" }} /></colgroup>
          <thead><tr><th>Client</th><th>Payment date</th><th>Payment status</th><th>Method</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {range(6).map((i) => (
              <tr key={i}><td><Sk w="70%" h={16} /></td><td><Sk w={80} h={16} /></td><td><Sk w={100} h={24} r={999} /></td><td><Sk w={90} h={16} /></td><td className="num"><Sk w={70} h={16} style={{ marginLeft: "auto" }} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function CollectPaymentSkeleton() {
  return (
    <Busy>
      <div className="qb">
        <div className="qb-top"><Sk w={300} h={32} /></div>
        <section className="qb-card"><Sk w={160} h={44} /><div style={{ height: 14 }} /><Sk w="100%" h={46} /><div style={{ height: 10 }} /><Sk w="100%" h={46} /></section>
        <section className="qb-card"><Sk w={220} h={22} /><div style={{ height: 14 }} /><Sk w="100%" h={120} /></section>
      </div>
    </Busy>
  );
}

export function BillingSkeleton() {
  return (
    <Busy>
      <section className="card panel"><div className="ph"><Sk w={90} h={24} /></div><div className="qs-body"><Sk w="60%" h={18} /><Sk h={14} style={{ marginTop: 16 }} /><Sk h={120} r={10} style={{ marginTop: 16 }} /></div></section>
    </Busy>
  );
}

export function ClientInvoiceSkeleton() {
  return (
    <Busy>
      <main className="cq">
        <header className="cq-head"><div className="cq-brand"><Sk w={64} h={44} /><Sk w={140} h={16} /></div><Sk w="60%" h={30} /><div style={{ height: 8 }} /><Sk w="80%" h={14} /></header>
        <section className="cq-card"><Sk w="50%" h={20} /><Sk w="100%" h={56} /><Sk w="100%" h={56} /></section>
      </main>
    </Busy>
  );
}

export function SettingsFormSkeleton() {
  return (
    <Busy>
      <div className="qb">
        <div className="qb-top"><Sk w={220} h={32} /></div>
        <section className="qb-card"><Sk w="100%" h={46} /><div style={{ height: 14 }} /><Sk w="100%" h={90} /><div style={{ height: 14 }} /><Sk w="100%" h={46} /></section>
      </div>
    </Busy>
  );
}

export function PaymentSkeleton() {
  return (
    <Busy>
      <div className="page pay-page">
        <div className="qh-row"><div className="who"><Sk w={110} h={18} /></div><div className="qh-actions"><Sk w={92} h={40} r={8} /><Sk w={130} h={40} r={8} /></div></div>
        <div className="pay-status"><Sk w={96} h={24} r={999} /></div>
        <Sk w={200} h={48} style={{ marginTop: 14 }} />
        <section className="card pay-client"><Sk w="40%" h={22} /><Sk w="30%" h={16} style={{ marginTop: 14 }} /><Sk w="25%" h={16} style={{ marginTop: 8 }} /></section>
        <section className="pay-details"><Sk w={120} h={28} />{range(3).map((i) => <Sk key={i} w="60%" h={16} style={{ marginTop: 14 }} />)}</section>
      </div>
    </Busy>
  );
}

export function CrewsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Crews</h1><Sk w={120} h={40} r={8} /></div>
      <Sk w="70%" h={18} style={{ marginBottom: 22 }} />
      <div className="card crews-card">{range(3).map((n) => <Sk key={n} h={48} r={8} style={{ marginBottom: 10 }} />)}</div>
    </Busy>
  );
}

export function ContactsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Contacts</h1><Sk w={130} h={38} r={8} /></div>
      <Sk w="70%" h={18} style={{ marginBottom: 22 }} />
      <div className="toolbar"><Sk w={300} h={44} r={8} style={{ maxWidth: "100%" }} /><Sk w={160} h={44} r={8} /></div>
      <div className="table-wrap">
        <table className="table single cat-table">
          <colgroup><col style={{ width: "26%" }} /><col style={{ width: 160 }} /><col style={{ width: 150 }} /><col /><col style={{ width: 130 }} /><col style={{ width: 150 }} /></colgroup>
          <thead><tr><th>Name</th><th>Type</th><th>Phone</th><th>Email</th><th>City</th><th>Client</th></tr></thead>
          <tbody>
            {range(8).map((i) => (
              <tr key={i}><td><Sk w="85%" h={16} /></td><td><Sk w={100} h={16} /></td><td><Sk w={110} h={16} /></td><td><Sk w="80%" h={16} /></td><td><Sk w={80} h={16} /></td><td><Sk w={90} h={16} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}

export function KitsSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>Kits</h1><Sk w={110} h={38} r={8} /></div>
      <div className="table-wrap">{range(5).map((n) => <div key={n} style={{ padding: "16px 12px" }}><Sk w="100%" h={20} /></div>)}</div>
    </Busy>
  );
}

/** The WorkDrive page (components/drive-page.tsx): title, tabs, the folder bar and the file table. */
/** The Admin's copy panel on the WorkDrive page (components/drive-copy-panel.tsx): title, note and the four counts. */
export function DriveCopyPanelSkeleton() {
  return (
    <Busy>
      <section className="dc-panel">
        <Sk w={260} h={20} />
        <Sk w="70%" h={14} style={{ marginTop: 10 }} />
        <div className="dc-counts">{range(4).map((n) => <Sk key={n} w={96} h={48} r={8} />)}</div>
      </section>
    </Busy>
  );
}

export function DriveSkeleton() {
  return (
    <Busy>
      <div className="page-head"><h1>WorkDrive</h1></div>
      <div className="tabs dr-tabs"><Sk w={70} h={20} style={{ margin: "12px 8px" }} /><Sk w={60} h={20} style={{ margin: "12px 8px" }} /><Sk w={70} h={20} style={{ margin: "12px 8px" }} /></div>
      <DriveRowsSkeleton bare withBar />
    </Busy>
  );
}

/** The folder bar (optional) and the file table of components/drive-browser.tsx, with the same columns: name 50%, modified 18%, by 18%, size 14%. */
export function DriveRowsSkeleton({ bare, withBar }: { bare?: boolean; withBar?: boolean }) {
  const body = (
    <>
      {withBar && <div className="dr-bar"><Sk w={140} h={20} /><div className="dr-actions"><Sk w={120} h={40} r={8} /><Sk w={100} h={40} r={8} /><Sk w={170} h={40} r={8} /></div></div>}
      <div className="table-wrap dr-wrap">
        <table className="table single dr-table">
          <colgroup><col style={{ width: "50%" }} /><col style={{ width: "18%" }} /><col style={{ width: "18%" }} /><col style={{ width: "14%" }} /></colgroup>
          <thead><tr><th>Name</th><th>Modified</th><th>By</th><th className="num">Size</th></tr></thead>
          <tbody>
            {range(7).map((n) => (
              <tr key={n}>
                <td><div className="dr-name"><Sk w={20} h={20} r={4} /><Sk w="60%" h={16} /></div></td>
                <td data-label="Modified"><Sk w="70%" h={14} /></td>
                <td data-label="By"><Sk w="60%" h={14} /></td>
                <td className="num" data-label="Size"><Sk w="50%" h={14} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
  return bare ? body : <Busy>{body}</Busy>;
}

/** The Projects tab of the WorkDrive page (components/project-drive-section.tsx): the toolbar and the project table, with the same columns:
 *  project 40%, client 26%, stage 22%, folder 12%. `bare` leaves out the toolbar (it is already on screen). */
export function DriveProjectsSkeleton({ bare }: { bare?: boolean }) {
  return (
    <Busy>
      {!bare && <div className="toolbar"><Sk w={320} h={16} /><Sk w={280} h={40} r={8} /></div>}
      <div className="table-wrap">
        <table className="table single">
          <colgroup><col style={{ width: "40%" }} /><col style={{ width: "26%" }} /><col style={{ width: "22%" }} /><col style={{ width: "12%" }} /></colgroup>
          <thead><tr><th>Project</th><th>Client</th><th>Stage</th><th>Folder</th></tr></thead>
          <tbody>
            {range(8).map((n) => (
              <tr key={n}>
                <td><div className="dr-name"><Sk w={20} h={20} r={4} /><Sk w="55%" h={16} /></div></td>
                <td data-label="Client"><Sk w="70%" h={14} /></td>
                <td data-label="Stage"><Sk w="75%" h={14} /></td>
                <td data-label="Folder"><Sk w="60%" h={14} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Busy>
  );
}
