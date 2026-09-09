import {
  SCRIPT_VARIABLES, asToken, resolveScriptNodes, resolveScriptText, scriptTokensUsed,
  scriptValuesFromCall, unfillableTokens,
} from './src/script-variables';

let fail = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++; };
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const values = scriptValuesFromCall({
  customerName: 'Priya Sharma', customerNumber: '+442079460123', customerEmail: 'priya@example.com',
  agentName: 'Sam Taylor', agentExtension: '1001', agentEmail: 'sam@example.com',
  companyName: 'Northwind Travel', campaignName: 'Autumn renewals', queueName: '',
});

ok(resolveScriptText('Hello {{Customer.FirstName}}, this is {{Agent.Name}} from {{Company.Name}}.', values)
   === 'Hello Priya, this is Sam Taylor from Northwind Travel.', 'a greeting fills in');
ok(resolveScriptText('{{ customer.firstname }} and {{CUSTOMER.NAME}}', values) === 'Priya and Priya Sharma',
   'case and spacing inside the braces do not matter');
ok(resolveScriptText('Call back on {{Agent.Extension}} or {{Agent.Email}}', values) === 'Call back on 1001 or sam@example.com',
   'agent details fill in');
ok(resolveScriptText('Queue: {{Queue.Name}}.', values) === 'Queue: .', 'an empty value leaves a blank, never braces');
ok(resolveScriptText('Ref {{Nonsense.Field}} ok', values) === 'Ref  ok', 'an unknown placeholder disappears rather than showing');
ok(resolveScriptText('Nothing to do here', values) === 'Nothing to do here', 'plain text is untouched');
ok(resolveScriptText('Rate is 50% {not a token} {{}}', values) === 'Rate is 50% {not a token} {{}}',
   'braces that are not a placeholder are left alone');

/* the shape a script is actually stored in */
const script = [
  { type: 'paragraph', children: [{ text: 'Hi {{Customer.FirstName}}, ' }, { text: '{{Agent.Name}}', bold: true }, { text: ' here.' }] },
  { type: 'bulleted-list', children: [
    { type: 'list-item', children: [{ text: 'Confirm {{Customer.Number}}' }] },
    { type: 'list-item', children: [{ text: 'Campaign: {{Campaign.Name}}' }] },
  ] },
];
const resolved: any = resolveScriptNodes(script, values);
ok(resolved[0].children[0].text === 'Hi Priya, ' && resolved[0].children[1].text === 'Sam Taylor',
   'nested rich-text nodes resolve, formatting kept');
ok(resolved[1].children[0].children[0].text === 'Confirm +442079460123', 'list items resolve');
ok(resolved[0].children[1].bold === true, 'marks survive the substitution');
ok((script[0].children[0] as any).text === 'Hi {{Customer.FirstName}}, ', 'the stored script is not modified by being read');

/* what an admin is told while writing */
ok(eq(scriptTokensUsed(script), ['Customer.FirstName', 'Agent.Name', 'Customer.Number', 'Campaign.Name']),
   'every placeholder used is listed once, in order');
ok(eq(unfillableTokens(script, 'queue'), ['Campaign.Name']), 'a queue script is warned about a campaign placeholder');
ok(eq(unfillableTokens(script, 'campaign'), []), 'the same script on a campaign has nothing missing');
ok(eq(unfillableTokens([{ children: [{ text: '{{Made.Up}}' }] }], 'campaign'), ['Made.Up']), 'an invented placeholder is flagged');

/* the values themselves */
const bare = scriptValuesFromCall({ customerName: 'Unknown Contact', customerNumber: '+441234', agentName: '  ' });
ok(bare['customer.name'] === '' && bare['customer.firstname'] === '', 'the switch\'s "Unknown Contact" is not read out');
ok(bare['agent.name'] === '' && bare['customer.number'] === '+441234', 'blank stays blank, the number survives');
ok(SCRIPT_VARIABLES.every((v) => /^[A-Z][A-Za-z]*\.[A-Z][A-Za-z]*$/.test(v.token)), 'every catalogue token is well formed');
ok(SCRIPT_VARIABLES.every((v) => v.availableOn.length > 0 && v.example && v.description), 'every catalogue entry is documented');
ok(asToken('Customer.Name') === '{{Customer.Name}}', 'the insert menu writes the right thing');
ok(SCRIPT_VARIABLES.every((v) => resolveScriptText(asToken(v.token), values) !== asToken(v.token)),
   'every catalogue token is one the resolver actually knows');

console.log(fail ? `FAILURES: ${fail}` : 'ALL PASS');
process.exit(fail ? 1 : 0);
