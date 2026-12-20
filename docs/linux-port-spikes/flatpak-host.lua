-- PoEssential PoB host over stdin/stdout, run with the Flatpak's own luajit:
--   flatpak run --command=luajit --cwd=<PoB dir> --filesystem=<this dir>:ro --filesystem=<bridge dir>:ro <app id> flatpak-host.lua <lua-utf8.so> <bridge dir>
-- Request: "<bytes>\n<Lua chunk>". Reply on stdout: "\30<ok|err> <bytes>\n<text>". PoB's own prints go to stderr.
local utf8so, bridgeDir = ...
local stdin, stdout, stderr = io.stdin, io.stdout, io.stderr
print = function(...) local t = {} for i = 1, select("#", ...) do t[i] = tostring((select(i, ...))) end stderr:write(table.concat(t, "\t"), "\n") end
package.preload["lua-utf8"] = assert(package.loadlib(utf8so, "luaopen_utf8"))
BRIDGE_DIR = bridgeDir
-- Newer LuaJIT only skips a "#!" first line; PoB's Launch.lua starts with "#@" (Rusty PoB strips it too).
local l_loadfile = loadfile
loadfile = function(path, ...)
	local fh = path and io.open(path, "rb")
	if not fh then return l_loadfile(path, ...) end
	local src = fh:read("*a"); fh:close()
	if src:sub(1, 1) == "#" then src = "--" .. src end
	return loadstring(src, "@" .. path)
end
dofile = function(path) return assert(loadfile(path))() end
local function reply(ok, text) text = tostring(text or "") stdout:write("\30", ok and "ok" or "err", " ", #text, "\n", text) stdout:flush() end
local f = assert(io.open(bridgeDir .. "/bridge.lua", "rb")); local code = f:read("*a"); f:close()
local ok, boot = pcall(assert(loadstring(code, "@bridge.lua")))
reply(ok, boot)
if not ok then return end
while true do
	local n = stdin:read("*l"); if not n then break end
	local chunk = stdin:read(tonumber(n))
	local fn, err = loadstring(chunk, "=request")
	if not fn then reply(false, err) else reply(pcall(fn)) end
end
