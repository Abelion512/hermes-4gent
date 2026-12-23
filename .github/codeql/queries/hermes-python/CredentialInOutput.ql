/**
 * @name Credential written to output
 * @description A credential value reaches print, stdout/stderr or a log call
 *              directly or through string formatting, without passing
 *              through a masking helper.
 * @kind path-problem
 * @problem.severity error
 * @security-severity 7.5
 * @precision high
 * @id hermes/py/credential-in-output
 * @tags security
 *       external/cwe/cwe-312
 *       external/cwe/cwe-532
 */

// Narrow replacement for py/clear-text-logging-sensitive-data. Differences:
//  - Sources are values the code names as a credential (parameter, variable,
//    attribute, dict key). The stock query also treats any call whose name
//    looks sensitive as a source, which here includes every config read.
//  - It follows the VALUE only (data flow, field- and key-sensitive) plus the
//    steps that put a value into output text: f-strings, %, +, .format(),
//    str(), slicing. The stock query uses taint tracking, so one credential
//    stored on an object marks every later read of that object.
//  - Results of the four masking helpers listed in `MaskingCall` are trusted.
//    The list is by exact name; a helper that is not listed raises an alert.
// Sources, masking helpers and string-building steps live in
// HermesCredentials.qll, shared with the storage query. The steps are written
// out there rather than imported from CodeQL's internal taint-tracking module,
// which has no stability promise.
import python
private import semmle.python.dataflow.new.DataFlow
private import semmle.python.security.dataflow.CleartextLoggingCustomizations
import HermesCredentials

/**
 * ACCEPTED BY DESIGN, not a credential. The flow this rule reports starts at `token = args[index]`
 * in `_read_tool_exec_flag` (`approval/detection/patterns.py`): a word of the command the user asked
 * about, named `token` because that is what the flag parser calls it, and the name is the whole
 * reason the source heuristic matched. From there it reaches the `hermes approvals test` preview
 * (`hermes_cli/approvals_test.py`, five results on the same flow), whose job is to print the command
 * as the detectors will judge it, normalized variants included. Nothing from a secret store is
 * involved, and masking the preview would remove the one thing it exists to show.
 *
 * The exclusion is on the source, not on the prints. Every other credential still alerts at every
 * print in the preview, and the canary below keeps the same shape alerting outside this file. What
 * the exclusion removes is the whole of this one definition — file, function and variable together
 * — as a source, so no flow from `token` in `_read_tool_exec_flag` is reported, to the preview's
 * prints or to any other sink. That is the width of the carve-out, stated as it is: a source
 * carve-out, not a print carve-out. A future assignment of a real credential to a variable named
 * `token` inside that one function would be excluded too.
 *
 * The canary in `.github/codeql/canaries/python/output.py` (`_render_text`, EXPECT ALERT) keeps the
 * same shape reporting outside that file. Residual risk, recorded rather than hidden: whoever runs
 * `hermes approvals test` with a real credential inside the command prints that credential, in a
 * terminal or in a CI log that keeps the output.
 */
class AcceptedCommandWordSource extends DataFlow::Node {
  AcceptedCommandWordSource() {
    exists(DefinitionNode def |
      def.(NameNode).getId() = "token" and
      def.getScope().getName() = "_read_tool_exec_flag" and
      def.getLocation().getFile().getRelativePath() = "approval/detection/patterns.py" and
      this.asCfgNode() = def.getValue()
    )
  }
}

private module CredentialInOutputConfig implements DataFlow::ConfigSig {
  predicate isSource(DataFlow::Node source) {
    source instanceof NamedCredential and not source instanceof AcceptedCommandWordSource
  }

  predicate isSink(DataFlow::Node sink) { sink instanceof CleartextLogging::Sink }

  predicate isBarrier(DataFlow::Node node) {
    node instanceof CleartextLogging::Sanitizer or node instanceof MaskingCall
  }

  predicate isAdditionalFlowStep(DataFlow::Node nodeFrom, DataFlow::Node nodeTo) {
    credentialTextStep(nodeFrom, nodeTo)
  }
}

module CredentialInOutputFlow = DataFlow::Global<CredentialInOutputConfig>;

import CredentialInOutputFlow::PathGraph

from CredentialInOutputFlow::PathNode source, CredentialInOutputFlow::PathNode sink
where CredentialInOutputFlow::flowPath(source, sink)
select sink.getNode(), source, sink, "This output contains $@ in clear text.", source.getNode(),
  "a credential value"
