-- Prepares a LuaJIT that isn't Path of Building's own Windows one (Linux) before bridge.lua runs:
-- PoEssential's own (src/main/pob/hostProcess.ts) or the Path of Building Flatpak's (host.lua).
--
--  - require("lua-utf8"): on Windows that's PoB's lua-utf8.dll; here the module PoEssential
--    brings (scripts/build-lua-runtime.sh), whose path is in LUA_UTF8. bridge.lua takes
--    package.loadlib and the native module loaders away, so it's the only one that can load.
--  - PoB's files can start with a launcher line ("#@SimpleGraphic" in Launch.lua). Newer LuaJIT
--    only skips a first line that starts with "#!", so files are read here and that line is
--    commented out.

local utf8so = LUA_UTF8
LUA_UTF8 = nil
if type(utf8so) ~= "string" then
	error("prelude.lua needs LUA_UTF8 (the lua-utf8 module's path).")
end
local openUtf8, err = package.loadlib(utf8so, "luaopen_utf8")
if not openUtf8 then
	error("Couldn't load lua-utf8: " .. tostring(err))
end
package.preload["lua-utf8"] = openUtf8

local open, loadstring = io.open, loadstring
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
	return loadstring(src, "@" .. path, "t") -- text only, see bridge.lua's sandbox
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

return "ok"
