/**
 * @name Uncontrolled data used in path expression
 * @description Accessing paths influenced by users can allow an attacker to access unexpected resources.
 * @kind path-problem
 * @problem.severity error
 * @security-severity 7.5
 * @sub-severity high
 * @precision high
 * @id hermes/py/path-injection
 * @tags correctness
 *       security
 *       external/cwe/cwe-022
 *       external/cwe/cwe-023
 *       external/cwe/cwe-036
 *       external/cwe/cwe-073
 *       external/cwe/cwe-099
 */

// Replaces py/path-injection: the stock query plus one sanitizer the model
// pack cannot express (most callers are in the defining module) and one
// source accepted by design.
import python
import semmle.python.dataflow.new.DataFlow
import semmle.python.security.dataflow.PathInjectionCustomizations
import semmle.python.security.dataflow.PathInjectionQuery
import PathInjectionFlow::PathGraph

/**
 * The result of `_normalize_board_slug` when called by bare name inside
 * hermes_cli/kanban_db.py, the module that defines it. It returns only `None`
 * or a string matching `^[a-z0-9][a-z0-9\-_]{0,63}$` and raises otherwise, so
 * it cannot carry a separator or a traversal sequence.
 *
 * Deliberately not matched by name alone: a same-named function elsewhere is
 * not this validator. Callers that import it are covered by the model pack
 * (.github/codeql/extensions/hermes-path-validators), which binds to the
 * hermes_cli.kanban_db import path.
 */
class NormalizeBoardSlugSanitizer extends PathInjection::Sanitizer, DataFlow::CallCfgNode {
  NormalizeBoardSlugSanitizer() {
    this.getFunction().asCfgNode().(NameNode).getId() = "_normalize_board_slug" and
    this.getLocation().getFile().getRelativePath() = "hermes_cli/kanban_db.py"
  }
}

/**
 * ACCEPTED BY DESIGN, not sanitized. The dashboard spot editor's save route
 * (`fs_write_text` in hermes_cli/web_routers/files.py) writes to whatever path
 * the signed-in user names; that is the feature. Its controls are dashboard
 * authentication and the sensitive-file / write-denied / approval-required
 * denylists applied in the route, none of which this query can evaluate, so
 * every filesystem call it reaches would be reported forever.
 *
 * Named by function and parameter on purpose: a new route does not inherit
 * this. Add one here only after reading its guards.
 */
class AcceptedFileManagerSource extends DataFlow::ParameterNode {
  AcceptedFileManagerSource() {
    exists(Function f |
      f.getName() = "fs_write_text" and
      f.getLocation().getFile().getRelativePath() = "hermes_cli/web_routers/files.py" and
      this.getParameter() = f.getArgByName("payload")
    )
  }
}

/**
 * ACCEPTED BY DESIGN, not sanitized. `read_python_declaration`
 * (`pm/plugin_declarations.py`) reads the fixed-name leaves `plugin.json`
 * and `pyproject.toml` under a caller-supplied plugin directory. Every
 * production caller passes a directory from local, already-trusted sources:
 * Hermes-home plugin discovery, plugin-root listings, staged installs under
 * the dependency home, or an explicit local CLI install/validate path. No
 * caller derives this directory from unauthenticated input, and the plugin
 * in it is imported or executed after install consent in most flows, so
 * reading its declaration first adds no privilege. The function also
 * refuses a leaf symlink whose resolved target escapes the resolved
 * directory. Named by function and parameter on purpose: a new caller
 * feeding this from a remote source must not inherit this acceptance.
 */
class AcceptedPluginDeclarationSource extends DataFlow::ParameterNode {
  AcceptedPluginDeclarationSource() {
    exists(Function f |
      f.getName() = "read_python_declaration" and
      f.getLocation().getFile().getRelativePath() = "pm/plugin_declarations.py" and
      this.getParameter() = f.getArgByName("plugin_dir")
    )
  }
}

/**
 * `plugin_dir.resolve()` in `read_python_declaration` sanitizes for this
 * query. Every leaf that function stats or reads is resolved through
 * `contained()`, which returns a path only when it lands inside this root,
 * so taint from the parameter does not flow past this call.
 *
 * Bound to that one call: the receiver must be the `plugin_dir` parameter.
 * Any other `.resolve()` in the file — `_canonical_core_root` resolving a
 * caller-supplied `project_root`, for instance — is not a containment
 * proof and must keep alerting.
 */
class PluginDeclarationResolveSanitizer extends PathInjection::Sanitizer, DataFlow::CallCfgNode {
  PluginDeclarationResolveSanitizer() {
    this.getFunction().(DataFlow::AttrRef).getAttributeName() = "resolve" and
    this.getLocation().getFile().getRelativePath() = "pm/plugin_declarations.py" and
    exists(DataFlow::Node receiver |
      receiver = this.getFunction().(DataFlow::AttrRef).getObject() and
      receiver.asExpr().(Name).getId() = "plugin_dir"
    )
  }
}

/**
 * `init_file.resolve()` in `_same_file` (`plugins/plugin_loader.py`) is only
 * compared for equality with `Path(mod.__file__).resolve()` to tell whether a
 * cached module came from this plugin's file. The resolved path is never
 * opened, read, written or listed, so the call cannot carry a caller-supplied
 * path to a filesystem access. Bound to that one call: the receiver must be
 * the `init_file` parameter of `_same_file`; the other `resolve()` calls in
 * the file keep alerting.
 */
class PluginLoaderSameFileResolveSanitizer extends PathInjection::Sanitizer, DataFlow::CallCfgNode {
  PluginLoaderSameFileResolveSanitizer() {
    this.getFunction().(DataFlow::AttrRef).getAttributeName() = "resolve" and
    this.getLocation().getFile().getRelativePath() = "plugins/plugin_loader.py" and
    this.getScope().getName() = "_same_file" and
    exists(DataFlow::Node receiver |
      receiver = this.getFunction().(DataFlow::AttrRef).getObject() and
      receiver.asExpr().(Name).getId() = "init_file"
    )
  }
}

/**
 * `Path(text)` in `resolve_sideload_source`
 * (`hermes_cli/local_runtime/sideload.py`) is the one place a sideload request's path becomes a
 * path object, and the rest of that function settles it before anything opens it: the value it
 * returns is resolved with symlinks followed, confirmed a regular `.gguf` file and confirmed
 * inside the user's home, the managed model directories or a root listed in
 * `local_models.sideload_roots`. Every other value raises `ValueError`, which the route answers
 * as a 422, and the route then links, copies and reads only the path that function returned.
 *
 * Bound to that one call: the callee must be `Path`, in that file, in that function. A route
 * that builds a path straight from a request field keeps alerting, and the function's code is
 * pinned in `trusted-functions.json`, so a confinement that is weakened fails the repo guards
 * instead of going quiet here.
 */
class SideloadSourcePathSanitizer extends PathInjection::Sanitizer, DataFlow::CallCfgNode {
  SideloadSourcePathSanitizer() {
    this.getFunction().asCfgNode().(NameNode).getId() = "Path" and
    this.getLocation().getFile().getRelativePath() = "hermes_cli/local_runtime/sideload.py" and
    this.getScope().getName() = "resolve_sideload_source"
  }
}

from PathInjectionFlow::PathNode source, PathInjectionFlow::PathNode sink
where
  PathInjectionFlow::flowPath(source, sink) and
  not source.getNode() instanceof AcceptedFileManagerSource and
  not source.getNode() instanceof AcceptedPluginDeclarationSource and
  not exists(DataFlow::CallCfgNode san |
    san instanceof PluginDeclarationResolveSanitizer and
    (
      sink.getNode() = san or
      sink.getNode() = san.getFunction() or
      sink.getNode() = san.getFunction().(DataFlow::AttrRef).getObject()
    )
  ) and
  not exists(DataFlow::CallCfgNode san |
    san instanceof PluginLoaderSameFileResolveSanitizer and
    (
      sink.getNode() = san or
      sink.getNode() = san.getFunction() or
      sink.getNode() = san.getFunction().(DataFlow::AttrRef).getObject()
    )
  ) and
  not exists(DataFlow::CallCfgNode san |
    san instanceof SideloadSourcePathSanitizer and
    (
      sink.getNode() = san or
      sink.getNode() = san.getFunction()
    )
  )
select sink.getNode(), source, sink, "This path depends on a $@.", source.getNode(),
  "user-provided value"
