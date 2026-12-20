# Security

## Reporting a problem

Please report security problems privately, not in a public issue: on this repository's
**Security** tab, choose **Report a vulnerability**. Say what's affected, how to reproduce it
(a build code, guide link, item text or file helps most) and what it lets someone do.

You'll get an answer within a week. Fixes ship as a normal update, and the report is credited in
the release notes unless you'd rather not be named.

## Supported versions

Only the latest release gets fixes. The app offers updates itself, so please check that a
problem still happens on the latest version first.

## What counts

PoEssential reads things other people make: build codes and links, guide pages, Build Planner
files, item text and loot filters. Problems worth reporting include:

- a shared build, guide or item that runs code, reads or writes files, reaches the network, or
  freezes or crashes the app (also at every start, once saved);
- a way around the app's window protections (sandbox, Content-Security-Policy, the checks on
  messages between windows), or past the Path of Building sandbox (`overlay/pob/bridge.lua`);
- a way to get an update, or a Path of Building version, onto players' PCs that wasn't approved;
- anything that sends players' data anywhere, or that breaks Grinding Gear Games' rules for
  third-party tools (one action per key press, no memory reading).

Earlier reviews, and what they changed, are in [`security-audit/`](security-audit/).
