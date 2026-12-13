import { describe, it, expect } from "vitest";
import { generateParseResult } from "../generator/pipeline.js";
import { CPlusPlusGenerator } from "../generator/cplusplus.js";
import { PythonGenerator } from "../generator/python.js";
import { VarType } from "../analyzer/types.js";
import { VariableInfo } from "../generator/variable-extractor.js";

// abc484_f writes queries as `{\rm Query}_i` (old-style font switch, capitalized)
// and describes the query formats in the problem statement, so the input section
// has a single <pre>. The lexer used to reject `\` and the query variable was
// only recognized when named exactly `query`.
const html = `<span class="lang-en">
  <section><h3>Input</h3><pre><var>N</var> <var>Q</var>
<var>A_1</var> <var>A_2</var> <var>\\dots</var> <var>A_N</var>
<var>{\\rm Query}_1</var>
<var>{\\rm Query}_2</var>
<var>\\vdots</var>
<var>{\\rm Query}_Q</var>
</pre></section>
  <section><h3>Sample Input 1</h3><pre>3 3
5 -1 3
2 1 3
1 3 5
2 1 3
</pre></section>
  <section><h3>Sample Output 1</h3><pre>No
Yes
</pre></section>
</span>`;

describe("{\\rm Query} notation (abc484_f style)", () => {
  const result = generateParseResult(html, "abc484_f", "url");
  const args = [
    result.formatTree!,
    result.variables as VariableInfo[],
    result.multipleCases,
    result.queryType,
    result.yesStr,
    result.noStr,
    result.mod,
    result.returnType,
    result.multipleColumns,
    result.multipleRows,
    result.variableArray,
  ] as const;

  it("detects a query-type problem from a capitalized Query variable", () => {
    expect(result.queryType).toBe(true);
    const query = result.variables.find((v) => v.name === "Query");
    expect(query?.type).toBe(VarType.Query);
  });

  it("generates a query loop instead of reading Query as an array", () => {
    const cpp = new CPlusPlusGenerator().generate(...args);
    expect(cpp).toContain("solve(int64_t N, int64_t Q, std::vector<int64_t> A)");
    expect(cpp).toContain("for (int i = 0; i < Q; i++)");
    expect(cpp).not.toContain("Query(Q)");

    const python = new PythonGenerator().generate(...args);
    expect(python).not.toContain("Query = ");
  });
});
