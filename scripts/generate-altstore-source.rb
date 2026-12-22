#!/usr/bin/env ruby
# Generates an AltStore / SideStore source (v2) json for one iOS app release.
require 'json'
require 'optparse'
require 'time'

KEYS = %w[ipa out name bundle-id version build download-url min-os icon-url website subtitle description changelog].freeze
REQUIRED = %w[ipa out name bundle-id version build download-url].freeze

options = {}
OptionParser.new do |parser|
  KEYS.each { |key| parser.on("--#{key} VALUE") { |value| options[key] = value } }
end.parse!

missing = REQUIRED.reject { |key| options[key] }
abort("missing options: #{missing.join(', ')}") unless missing.empty?

version = {
  version: options['version'],
  buildVersion: options['build'],
  date: Time.now.utc.iso8601,
  localizedDescription: options['changelog'],
  downloadURL: options['download-url'],
  size: File.size(options['ipa']),
  minOSVersion: options['min-os']
}.compact

app = {
  name: options['name'],
  bundleIdentifier: options['bundle-id'],
  developerName: 'Akylas',
  subtitle: options['subtitle'],
  localizedDescription: options['description'] || options['name'],
  iconURL: options['icon-url'],
  category: 'utilities',
  appPermissions: { entitlements: [], privacy: {} },
  versions: [version]
}.compact

source = {
  name: options['name'],
  subtitle: options['subtitle'],
  description: options['description'],
  iconURL: options['icon-url'],
  website: options['website'],
  apps: [app],
  news: []
}.compact

File.write(options['out'], JSON.pretty_generate(source) + "\n")
