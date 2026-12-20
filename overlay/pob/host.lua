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

-- lua-utf8 and PoB's "#@" first lines: prelude.lua (shared with PoEssential's own LuaJIT).
do
	local fh, openErr = open(bridgeDir .. "/prelude.lua", "rb")
	if not fh then
		reply(false, openErr)
		return
	end
	local prelude, parseErr = loadstring(fh:read("*a"), "@" .. bridgeDir .. "/prelude.lua")
	fh:close()
	if not prelude then
		reply(false, parseErr)
		return
	end
	LUA_UTF8 = utf8so
	local ok, preludeErr = pcall(prelude)
	if not ok then
		reply(false, preludeErr)
		return
	end
end

BRIDGE_DIR = bridgeDir
local bridge, loadErr = loadfile(bridgeDir .. "/bridge.lua")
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
