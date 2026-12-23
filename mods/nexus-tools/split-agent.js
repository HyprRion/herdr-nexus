// Herdr Nexus distribution (HyprRion): adapted for the Nexus layout. See THIRD-PARTY-NOTICES.md.
// Load the remote login environment and give the terminal to the Agent.
// the executable and every argument are passed separately.
export function splitAgentArgv(argv, machine) {
  if (!argv?.length || !machine) return argv;
  const script = [
    'shell=${SHELL:-/bin/sh}',
    'case "${shell##*/}" in',
    '  fish) exec "$shell" -lic \'exec $argv[2..]\' "$shell" "$@" ;;',
    '  sh|bash|zsh|dash|ksh) exec "$shell" -lic \'exec "$@"\' "$shell" "$@" ;;',
    '  *) exec sh -c \'exec "$@"\' sh "$@" ;;',
    'esac',
  ].join("\n");
  // Keep the executable at argv[4] for Herdr’s remote Windows fallback.
  return ["sh", "-c", script, "sh", ...argv];
}