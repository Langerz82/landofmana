# This file is part of Land of Mana (https://github.com/Langerz82/landofmana).
# SPDX-License-Identifier: GPL-3.0-only
# Copyright (C) 2023-2026 Joshua Langley and contributors
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, version 3 of the License.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
# GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public License
# along with this program. See the LICENSE file in the project root,
# or <https://www.gnu.org/licenses/>.

@tool
extends EditorPlugin
## After the editor exports the "Web" or "CrazyGames" preset, runs the matching
## package script (web-package-* / crazygames-package-*: -win.bat on Windows,
## -linux.sh elsewhere) with --no-export, so build/web and build/crazygames get
## music/, index.pck.gz and .htaccess without running the script by hand.
##
## A release export of the "Web" preset is then pushed to itch.io with butler
## (itch-push-*). That does nothing when butler isn't installed or logged in, or
## when LOM_ITCH is 0. Debug exports are never pushed: they use the test server.
##
## Skipped when the export comes from a package script itself (it sets
## LOM_PACKAGING before running Godot headless and packages afterwards), and
## when the preset is exported somewhere other than its default index.html
## (the scripts only work on build/web and build/crazygames).

var _exporter: PackageExporter


func _enter_tree() -> void:
	_exporter = PackageExporter.new()
	add_export_plugin(_exporter)


func _exit_tree() -> void:
	remove_export_plugin(_exporter)
	_exporter = null


class PackageExporter extends EditorExportPlugin:
	var _base := ""   # "web-package" / "crazygames-package", or "" to do nothing
	var _debug := false

	func _get_name() -> String:
		return "LandOfManaWebPackage"

	func _export_begin(features: PackedStringArray, is_debug: bool, path: String, _flags: int) -> void:
		_base = ""
		if not features.has("web") or OS.get_environment("LOM_PACKAGING") != "":
			return
		var crazy := features.has("crazygames")
		var expected := "build/crazygames/index.html" if crazy else "build/web/index.html"
		if _norm(path) != _norm(expected):
			push_warning("Web Package: exported to %s, not %s -- not running the package script." % [path, expected])
			return
		_base = "crazygames-package" if crazy else "web-package"
		_debug = is_debug

	## Called once the export has written its files.
	func _export_end() -> void:
		if _base == "":
			return
		var base := _base
		_base = ""
		if not _run(base, "--no-export") or base != "web-package":
			return
		if _debug:
			print("Web Package: debug export -- not pushed to itch.io (untick \"Export With Debug\" to push).")
		else:
			_run("itch-push", "--auto")

	## Runs <base>-win.bat / <base>-linux.sh and prints its output: true if it worked.
	func _run(base: String, arg: String) -> bool:
		var dir := ProjectSettings.globalize_path("res://")
		var output: Array = []
		var code: int
		if OS.get_name() == "Windows":
			code = OS.execute("cmd.exe", ["/c", dir.path_join(base + "-win.bat").replace("/", "\\"), arg], output, true)
		else:
			code = OS.execute("bash", [dir.path_join(base + "-linux.sh"), arg], output, true)
		for chunk in output:
			print(str(chunk).strip_edges())
		if code != 0:
			push_error("Web Package: %s failed (exit code %d)." % [base, code])
			return false
		if base != "itch-push":   # which says itself whether it pushed
			print("Web Package: %s done." % base)
		return true

	static func _norm(p: String) -> String:
		if p.is_relative_path():
			p = ProjectSettings.globalize_path("res://").path_join(p)
		p = p.replace("\\", "/").simplify_path()
		return p.to_lower() if OS.get_name() == "Windows" else p
