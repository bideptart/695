#!/usr/bin/env python3
"""Rebuild spam-protection-audit.html from README.md. Run from this directory."""
import markdown, re
md = open('README.md').read()
body_md = md.split('\n---\n', 1)[1]
mk = markdown.Markdown(extensions=['tables', 'toc', 'sane_lists'], extension_configs={'toc': {'toc_depth': '2'}})
body = mk.convert(body_md)
toc_inner = re.sub(r'^<div class="toc">|</div>$', '', mk.toc.strip())
body = body.replace('<table>', '<div class="tablewrap"><table>').replace('</table>', '</table></div>')
body = body.replace('<strong>NOT DOCUMENTED</strong>', 'NOT DOCUMENTED').replace('NOT DOCUMENTED', '<span class="nd">NOT DOCUMENTED</span>')
body = body.replace('<strong>I infer</strong>', '<span class="infer">I infer</span>')
body = body.replace('<td><strong>MCM today</strong></td>', '<td class="us"><strong>MCM today</strong></td>')

panels = '''<div class="two">
  <div class="prob a"><span class="tag">Problem A · outbound</span><h3>Our customer's numbers get labelled "Spam Likely"</h3><p>On other people's phones, so nobody answers. Hurts sales and dialer customers.</p><p class="who">Market names: Number reputation, Spam Watch, Number Health, Voice Integrity. <strong>We have nothing for this today.</strong></p></div>
  <div class="prob b"><span class="tag">Problem B · inbound</span><h3>Spam and robocalls ring our customer's agents</h3><p>Wasting time on every seat, in every queue.</p><p class="who">Market names: Spam blocking, call screening, blocklist, Suspected spam. <strong>We have one working piece: a per-contact Blocked tag the switch really enforces.</strong></p></div>
</div>
'''
i = body.index('<h2 id="1-the-one-minute-answer">'); j = body.index('<div class="tablewrap">', i)
k = body.index('</div>', body.index('</table>', j)) + len('</div>')
body = body[:j] + panels + body[k:]

header = f'''<div class="page">
<aside class="side">
  <p class="eyebrow">Contents</p>
  {toc_inner}
  <div class="meta"><b>8 September 2026</b><br>Research on 24 vendors and 12 data providers, plus a read-only audit of the live switch. Nothing was changed.<br><br>Source and appendices: <code>docs/spam-protection-audit-2026-09-08/</code></div>
</aside>
<main>
<p class="kicker">UCaaS / CCaaS · deep research audit</p>
<h1>Spam Protection Audit</h1>
<p class="lede">How CallHippo's Spam Watch works, what the rest of the market does about spam calls, and how MyCountryMobile would add spam filtering. Plain English. Every vendor claim has a source in the appendices.</p>
'''
foot = '''<p class="foot">Prepared 8 September 2026 from public documentation and a read-only audit of the production switch. Prices quoted are the vendors' published list prices as evidence of the market, not proposed prices for this product.</p></main></div>
'''
head = open('_head.html').read()
out = head + header + body + foot
open('spam-protection-audit.html', 'w').write(out)
print('built', len(out), 'bytes; panels', out.count('class="prob'), '; h2', len(re.findall(r'<h2 id=', body)), '; toc', toc_inner.count('<li>'))
