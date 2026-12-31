"use strict";

/**
 * ParallelOS 全局命名空间
 */

window.ParallelOS = window.ParallelOS || {};

/**
 * 系统配置
 */

ParallelOS.Config = {

    // 系统基本信息
    system: {
        name: "ParallelOS",
        version: "0.1.0",
        build: 1001,
        channel: "Alpha",
        architecture: "Web",
        language: "zh-CN",
        developer: "ParallelOS Project"
    },

    // 引导配置
    boot: {
        enableAnimation: true,
        showProgress: true,
        showLogs: false,
        enableDebug: true,

        // 各引导阶段的最短展示时间
        stageDelay: 450,

        // 开机完成后停留时间
        finishDelay: 700
    },

    // 默认桌面配置
    desktop: {
        theme: "dark",
        accentColor: "#528bff",
        wallpaper: null,
        iconSize: 48,
        showDesktopIcons: true,
        taskbarPosition: "bottom",
        taskbarHeight: 52,
        autoHideTaskbar: false
    },

    // 窗口配置
    windows: {
        defaultWidth: 850,
        defaultHeight: 560,
        minimumWidth: 280,
        minimumHeight: 180,
        borderRadius: 14,
        enableAnimations: true,
        enableSnap: true
    },

    // 虚拟文件系统配置
    filesystem: {
        databaseName: "ParallelOS_FS",
        databaseVersion: 1,
        defaultDrive: "C:",
        recycleBin: "C:/RecycleBin",
        systemDirectory: "C:/ParallelOS",
        usersDirectory: "C:/Users",
        applicationsDirectory: "C:/Program Files"
    },

    // 用户配置
    users: {
        defaultUsername: "Administrator",
        allowMultipleUsers: true,
        enableLockScreen: true
    },

    // 应用安装包配置
    packages: {
        extension: ".ppkg",
        manifest: "manifest.json",
        formatVersion: 1,
        installDirectory: "C:/Program Files"
    },

    // 安全配置（后续模块实现）
    security: {
        sandboxEnabled: true,
        permissionRequired: true,
        allowUnsignedPackages: false
    },

    // 系统声音
    audio: {
        enabled: true,
        volume: 80,
        startupSound: false,
        shutdownSound: false
    },

    // 日期和时间
    time: {
        format: "24h",
        showSeconds: false,
        locale: "zh-CN"
    }

};

/**
 * 系统运行时状态
 */

ParallelOS.Runtime = {

    status: "initializing",

    bootTime: null,

    bootDuration: null,

    currentUser: null,

    initialized: false,

    environment: {},

    services: new Map(),

    processes: new Map(),

    applications: new Map(),

    windows: new Map()

};

console.info(
    "[ParallelOS] Configuration loaded."
);
