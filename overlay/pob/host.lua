-- Runs bridge.lua for PoEssential over stdin/stdout, in a LuaJIT that isn't PoEssential's own:
-- on Linux, the installed Path of Building's (the Rusty Path of Building Flatpak), started by
-- src/main/pob/flatpak.ts inside a locked-down Flatpak sandbox with the PoB folder as the
-- working directory:
--
--   luajit host.lua <lua-utf8.so> <bridge dir>
--
-- Requests on stdin:  "<bytes>\n<Lua chunk>"  (chunks are built by PoEssential: luaCall in luaHost.ts)
-- Replies on stdout:  "\30ok <bytes>\n<text>" or "\30err <bytes>\n<message>"
-- The first reply is bridge.lua's start-up result. PoB's own console output goes to stderr.

local utf8so, bridgeDir = ...
local stdin, stdout, stderr = io.stdin, io.stdout, io.stderr
local open, loadstring, tostring, tonumber = io.open, loadstring, tostring, tonumber

local function reply(ok, text)
	text = tostring(text == nil and "" or text)
	stdout:write("\30", ok and "ok" or "err", " ", #text, "\n", text)
	stdout:flush()
end

if not utf8so or not bridgeDir then
	reply(false, "host.lua needs the lua-utf8 module and the bridge folder.")
	return
end

-- Only replies go to stdout.
print = function(...)
	local parts = {}
	for i = 1, select("#", ...) do
		parts[i] = tostring((select(i, ...)))
	end
	stderr:write(table.concat(parts, "\t"), "\n")
end

-- PoB needs require("lua-utf8"); on Windows that's PoB's lua-utf8.dll. bridge.lua takes
-- package.loadlib away afterwards, so this is the only native module that can load.
local openUtf8, err = package.loadlib(utf8so, "luaopen_utf8")
if not openUtf8 then
	reply(false, "Couldn't load lua-utf8: " .. tostring(err))
	return
end
package.preload["lua-utf8"] = openUtf8

-- PoB's files can start with a launcher line ("#@SimpleGraphic" in Launch.lua). Newer LuaJIT only
-- skips a first line that starts with "#!", so read the file here and comment that line out.
local function loadPobFile(path)
	local fh, openErr = open(path, "rb")
	if not fh then
		return nil, openErr
	end
	local src = fh:read("*a")
	fh:close()
	if src:sub(1, 1) == "#" then
		src = "--" .. src
	end
	return loadstring(src, "@" .. path)
end
local stdLoadfile = loadfile
loadfile = function(path, ...)
	if path == nil then
		return stdLoadfile(path, ...)
	end
	return loadPobFile(path)
end
dofile = function(path)
	return assert(loadPobFile(path))()
end

BRIDGE_DIR = bridgeDir
local bridge, loadErr = loadPobFile(bridgeDir .. "/bridge.lua")
if not bridge then
	reply(false, loadErr)
	return
end
local started, boot = pcall(bridge)
reply(started, boot)
if not started then
	return
end

while true do
	local size = stdin:read("*l")
	if not size then
		break -- PoEssential closed the pipe
	end
	local n = tonumber(size)
	local chunk = n and n >= 0 and stdin:read(n)
	if not chunk then
		break
	end
	local fn, parseErr = loadstring(chunk, "=request")
	if fn then
		reply(pcall(fn))
	else
		reply(false, parseErr)
	end
end
