/** A made-up web for the programs: whole pages by address, with the scripts that real sites have. */
import { Effect } from "effect"
import { Browser } from "effect-browser"
import { HttpServerResponse } from "effect/http"

const page = (title: string, body: string, head = "") =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:16px}</style>${head}</head><body>${body}</body></html>`

const pages: Record<string, string> = {
  "https://news.example/": page(
    "News",
    `<nav><a href="/">Home</a> <a href="/world">World</a></nav>
    <form action="/results" role="search"><input name="q" aria-label="Search"><button aria-label="Search">🔍</button></form>
    <h1>Today</h1><p>Nothing   much
    happened.</p>`
  ),
  "https://news.example/results": page(
    "Results",
    `<h1>3 results</h1><ol><li><a href="/1">Effect 4 is out</a></li><li>Two</li><li>Three</li></ol>`
  ),
  "https://shop.example/login": page(
    "Log in",
    `<form action="/account" method="post">
    <label>Email <input name="email"></label><label>Password <input name="password" type="password"></label><button>Sign in</button></form>`
  ),
  "https://shop.example/account": page("Account", `<h1>Your account</h1><p>Welcome back.</p>`),
  "https://shop.example/list": page(
    "List",
    `<table><thead><tr><th>Name</th><th>Price</th></tr></thead><tbody>
    <tr><td>Tea</td><td>4.50</td></tr><tr><td>Coffee</td><td>7.25</td></tr></tbody></table>`
  ),
  "https://shop.example/start": page(
    "Start",
    `<a href="/terms" target="_blank">Terms</a> <button onclick="document.body.append(' Continued')">Continue</button>`
  ),
  "https://shop.example/terms": page("Terms", `<h1>Terms</h1><p>Be nice.</p>`),
  "https://shop.example/order": page(
    "Order",
    `<div id="wait" style="position:fixed;inset:0;background:#fffc">One moment</div>
    <button onclick="this.dataset.n = +(this.dataset.n ?? 0) + 1; document.title = 'Ordered ' + this.dataset.n">Place order</button>
    <script>setTimeout(() => document.getElementById("wait").remove(), 700)</script>`
  ),
  "https://todo.example/": page(
    "To do",
    `<input placeholder="What needs to be done?"><ul><li>Water plants</li></ul>
    <script>document.querySelector("input").addEventListener("keydown", (e) => { if (e.key === "Enter") setTimeout(() => {
      const li = document.createElement("li"); li.innerHTML = "<label><input type=checkbox> " + e.target.value + "</label>"; document.querySelector("ul").append(li); e.target.value = "" }, 200) })</script>`
  ),
  "https://shop.example/": page(
    "Shop",
    `<div data-testid="hero" style="background:#28c;width:min(100%,800px);height:200px;color:#fff">Sale</div>`
  ),
  "https://club.example/": page(
    "Club",
    `<style>.box{position:absolute;opacity:0;width:0;height:0}</style>
    <input class="box" type="checkbox" id="r"><label for="r">Remember me</label><button>Log in</button><p id="s"></p>
    <script>document.querySelector("button").onclick = () => { s.textContent = "Signing in…"; setTimeout(() => {
      document.cookie = "session=1; path=/"; if (r.checked) document.cookie = "remember=1; path=/"; s.textContent = "Done" }, 500) }</script>`
  ),
  "https://shop.example/checkout": page(
    "Checkout",
    `<style>@font-face{font-family:F;src:url(https://cdn.example/f.woff2)} p{font-family:F}</style>
    <button onclick="fetch('https://api.shop.example/stock',{headers:{'x-shop':'1'}}).then((r)=>r.json()).then((r)=>{p.textContent=r.inStock?'In stock':'Sold out'},(e)=>{p.textContent='Failed: '+e.message})">Check</button><p id="p">?</p>`
  ),
  "https://docs.example/": page(
    "Report",
    `<h1>Report</h1><button onclick="const n = prompt('New name', 'Report'); if (n) document.querySelector('h1').textContent = n">Rename</button>`
  ),
  "https://coin.example/": page(
    "Coin",
    `<table><tr><th>Coin</th><th>Price</th></tr><tr><td>Tea coin</td><td data-testid="price">1.00</td></tr></table>
    <script>let n = 0; setInterval(() => { if (++n < 4) document.querySelector("[data-testid=price]").textContent = (1 + n / 10).toFixed(2) }, 250)</script>`
  ),
  "https://tabs.example/": page(
    "Tabs",
    `<a href="/new" target="_blank">a link</a> <button onclick="window.open('/new')">a script</button>
    <a href="/new" target="_blank" rel="opener">a link that keeps its opener</a>`
  ),
  "https://tabs.example/new": page(
    "New",
    `<p>New tab</p>`,
    `<script>document.title = [window.mine, innerWidth, Intl.DateTimeFormat().resolvedOptions().timeZone].join(" ")</script>`
  ),
  "https://flights.example/": page(
    "Flights",
    `<style>#c{position:fixed;inset:0;background:#0008}#c div{margin:80px auto;width:300px;background:#fff;padding:20px}</style>
    <h1>Find a flight</h1><form id="f"><label>From <input name="from"></label><label>To <input name="to"></label>
    <label>Day <select name="day"><option>1 May</option><option>2 May</option><option>3 May</option></select></label><button>Search</button></form>
    <div id="out" role="status"></div><table id="t"></table>
    <div id="c"><div role="dialog" aria-label="Cookies"><p>We use cookies.</p><button onclick="c.remove()">Accept</button></div></div>
    <script>f.onsubmit = (e) => { e.preventDefault(); const d = new FormData(f); out.textContent = "Searching…"; fetch("/api/search").then(() => { out.textContent = "";
      t.innerHTML = "<tr><th>Airline</th><th>Price</th><th></th></tr>" + [["Norse Air", 129], ["Tejo Airways", 94], ["Fjord", 151]].map(([a, p]) =>
        "<tr><td>" + a + "</td><td>€" + p + "</td><td><a target=_blank href='/details?" + a.split(" ")[0] + "'>Details</a> <button onclick=\\"document.title='Bought'\\">Buy now</button></td></tr>").join("") }) }</script>`
  ),
  "https://flights.example/details": page(
    "Details",
    `<h1>Tejo Airways 512</h1><p>Lisbon to Oslo, 3 May, 08:15. No bags.</p>`
  ),
  "https://mail.example/": page(
    "Mail",
    `<div id="app">Loading…</div><script>setTimeout(() => { app.innerHTML =
    '<h2>Inbox</h2><div class="unread"><b class="subject">Hello</b></div><div><b class="subject">Old</b></div><div class="unread"><b class="subject">Invoice</b></div>' }, 400)</script>`
  )
}

export const requests: Array<string> = []
/** Answers every request of a program from the pages above. */
export const web = Browser.onRequest("*", (request) =>
  Effect.gen(function*() {
    requests.push(`${request.method} ${request.url}`)
    if (request.url === "https://api.shop.example/stock") return yield* HttpServerResponse.json({ inStock: true })
    if (request.url === "https://flights.example/api/search") {
      return yield* Effect.delay(HttpServerResponse.json([]), "900 millis")
    }
    const html = pages[request.url.replace(/[?#].*$/, "")]
    if (request.url.endsWith("/favicon.ico")) {
      return HttpServerResponse.empty({ status: 404 })
    }
    return html === undefined ? HttpServerResponse.text("Not here", { status: 404 }) : HttpServerResponse.html(html)
  }))
