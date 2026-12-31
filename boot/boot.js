"use strict";

(function () {

    /**
     * ParallelOS Bootloader
     */

    class Bootloader {

        constructor() {

            this.screen =
                document.getElementById("boot-screen");

            this.progressBar =
                document.getElementById("progress-bar");

            this.progressTrack =
                document.querySelector(".progress-track");

            this.progressText =
                document.getElementById("boot-percent");

            this.statusText =
                document.getElementById("boot-status");

            this.logPanel =
                document.getElementById("boot-log");

            this.versionText =
                document.getElementById("boot-version");

            this.welcomeScreen =
                document.getElementById("welcome-screen");

            this.errorScreen =
                document.getElementById("error-screen");

            this.errorMessage =
                document.getElementById("error-message");

            this.systemInformation =
                document.getElementById("system-information");

            this.progress = 0;

            this.logs = [];

            this.startTime = 0;

            this.running = false;

            this.failed = false;

            this.config = null;

            this.runtime = null;

            this.bindEvents();

        }

        /**
         * 绑定事件
         */

        bindEvents() {

            document.addEventListener("keydown", (event) => {

                if (
                    event.key === "F2" &&
                    this.running
                ) {

                    event.preventDefault();

                    this.toggleLogs();

                }

            });

            document
                .getElementById("restart-button")
                .addEventListener("click", () => {

                    this.restart();

                });

            document
                .getElementById("error-restart")
                .addEventListener("click", () => {

                    this.restart();

                });

            window.addEventListener("error", (event) => {

                if (this.running && event.error) {

                    this.handleError(event.error);

                }

            });

            window.addEventListener(
                "unhandledrejection",
                (event) => {

                    if (this.running) {

                        this.handleError(event.reason);

                    }

                }
            );

        }

        /**
         * 延迟工具
         */

        sleep(milliseconds) {

            return new Promise((resolve) => {

                setTimeout(resolve, milliseconds);

            });

        }

        /**
         * 获取引导耗时
         */

        getElapsedTime() {

            return (
                (performance.now() - this.startTime) / 1000
            ).toFixed(3);

        }

        /**
         * 输出系统引导日志
         */

        log(message, type = "info") {

            const time = this.getElapsedTime();

            const entry = {

                time: time,

                type: type,

                message: String(message)

            };

            this.logs.push(entry);

            const line = document.createElement("div");

            line.className = `log-${type}`;

            line.textContent =
                `[${time}s] [${type.toUpperCase()}] ${message}`;

            this.logPanel.appendChild(line);

            this.logPanel.scrollTop =
                this.logPanel.scrollHeight;

            if (
                this.config?.boot.enableDebug ||
                type === "error"
            ) {

                const output =
                    `[ParallelOS] ${message}`;

                switch (type) {

                    case "error":
                        console.error(output);
                        break;

                    case "warning":
                        console.warn(output);
                        break;

                    default:
                        console.info(output);

                }

            }

        }

        /**
         * 显示或隐藏日志
         */

        toggleLogs() {

            this.logPanel.hidden =
                !this.logPanel.hidden;

            if (!this.logPanel.hidden) {

                this.logPanel.scrollTop =
                    this.logPanel.scrollHeight;

            }

        }

        /**
         * 更新进度
         */

        setProgress(value, message) {

            this.progress = Math.max(
                0,
                Math.min(100, value)
            );

            this.progressBar.style.width =
                `${this.progress}%`;

            this.progressText.textContent =
                `${Math.round(this.progress)}%`;

            this.progressTrack.setAttribute(
                "aria-valuenow",
                String(this.progress)
            );

            if (message) {

                this.statusText.textContent = message;

            }

        }

        /**
         * 检查系统配置
         */

        loadConfiguration() {

            if (
                !window.ParallelOS ||
                !window.ParallelOS.Config ||
                !window.ParallelOS.Runtime
            ) {

                throw new Error(
                    "BOOT_CONFIG_MISSING: 系统配置文件缺失。"
                );

            }

            this.config = window.ParallelOS.Config;

            this.runtime = window.ParallelOS.Runtime;

            this.runtime.status = "booting";

            this.runtime.bootTime = Date.now();

            const system = this.config.system;

            this.versionText.textContent =
                `${system.name} ` +
                `${system.version} ` +
                `${system.channel} ` +
                `Build ${system.build}`;

            this.logPanel.hidden =
                !this.config.boot.showLogs;

            document.querySelector(
                ".loading-area"
            ).hidden = !this.config.boot.showProgress;

            if (!this.config.boot.enableAnimation) {

                const style = document.createElement("style");

                style.textContent = `
                    #boot-screen,
                    #boot-screen *,
                    #boot-screen *::before,
                    #boot-screen *::after {
                        animation: none !important;
                        transition: none !important;
                    }
                `;

                document.head.appendChild(style);

            }

            this.log(
                `${system.name} ${system.version} ${system.channel}`,
                "success"
            );

            this.log(
                `Build number: ${system.build}`
            );

            this.log(
                "System configuration loaded.",
                "success"
            );

        }

        /**
         * 检测浏览器环境
         */

        detectEnvironment() {

            const environment = {

                language:
                    navigator.language,

                online:
                    navigator.onLine,

                logicalProcessors:
                    navigator.hardwareConcurrency || null,

                deviceMemory:
                    navigator.deviceMemory || null,

                screenWidth:
                    window.screen.width,

                screenHeight:
                    window.screen.height,

                pixelRatio:
                    window.devicePixelRatio || 1,

                secureContext:
                    window.isSecureContext,

                indexedDB:
                    "indexedDB" in window,

                worker:
                    "Worker" in window,

                serviceWorker:
                    "serviceWorker" in navigator,

                opfs:
                    Boolean(
                        navigator.storage &&
                        navigator.storage.getDirectory
                    ),

                webAssembly:
                    "WebAssembly" in window,

                webSocket:
                    "WebSocket" in window,

                touchSupport:
                    navigator.maxTouchPoints > 0

            };

            this.runtime.environment = environment;

            this.log(
                `Screen: ${environment.screenWidth}` +
                `x${environment.screenHeight}`
            );

            this.log(
                `Logical processors: ${
                    environment.logicalProcessors ?? "Unknown"
                }`
            );

            this.log(
                `Approximate memory: ${
                    environment.deviceMemory
                        ? environment.deviceMemory + " GB"
                        : "Unknown"
                }`
            );

            this.log(
                `Network: ${
                    environment.online
                        ? "Online"
                        : "Offline"
                }`
            );

            this.log(
                "Environment detection completed.",
                "success"
            );

        }

        /**
         * 检查浏览器能力
         */

        checkCompatibility() {

            const env = this.runtime.environment;

            if (!env.indexedDB) {

                this.log(
                    "IndexedDB unavailable. Persistent storage may fail.",
                    "warning"
                );

            } else {

                this.log(
                    "IndexedDB API supported.",
                    "success"
                );

            }

            if (!env.worker) {

                this.log(
                    "Web Workers unavailable.",
                    "warning"
                );

            } else {

                this.log(
                    "Web Workers supported.",
                    "success"
                );

            }

            if (!env.serviceWorker) {

                this.log(
                    "Service Worker unavailable.",
                    "warning"
                );

            } else {

                this.log(
                    "Service Worker API supported.",
                    "success"
                );

            }

            if (!env.opfs) {

                this.log(
                    "OPFS unavailable. IndexedDB fallback planned.",
                    "warning"
                );

            } else {

                this.log(
                    "OPFS API supported.",
                    "success"
                );

            }

            if (!env.secureContext) {

                this.log(
                    "Some APIs require HTTPS or localhost.",
                    "warning"
                );

            }

            if (env.webAssembly) {

                this.log(
                    "WebAssembly supported.",
                    "success"
                );

            }

            this.log(
                "Compatibility check completed.",
                "success"
            );

        }

        /**
         * 检查界面挂载节点
         */

        initializeInterface() {

            const requiredContainers = [

                "os-root",
                "desktop-root",
                "window-root",
                "notification-root",
                "dialog-root"

            ];

            for (const id of requiredContainers) {

                const element =
                    document.getElementById(id);

                if (!element) {

                    throw new Error(
                        `UI_CONTAINER_MISSING: ${id}`
                    );

                }

                this.log(
                    `UI container detected: ${id}`,
                    "success"
                );

            }

            this.log(
                "Interface containers initialized.",
                "success"
            );

        }

        /**
         * 检查运行时数据结构
         */

        initializeRuntime() {

            const registries = [

                "services",
                "processes",
                "applications",
                "windows"

            ];

            for (const name of registries) {

                if (!(this.runtime[name] instanceof Map)) {

                    throw new Error(
                        `INVALID_RUNTIME_REGISTRY: ${name}`
                    );

                }

                this.log(
                    `Runtime registry ready: ${name}`,
                    "success"
                );

            }

            this.log(
                "Runtime initialization completed.",
                "success"
            );

        }

        /**
         * 后续系统核心挂载接口
         */

        async initializeKernel() {

            const container = document.getElementById("desktop-root");
            if (!container) {
                throw new Error("DESKTOP_CONTAINER_NOT_FOUND");
            }

            this.log("正在加载 ParallelOS 系统模块...");

            const { bootstrapParallelOS } = await import(
                "../system/parallelOSBootstrap.js"
            );

            // 完整启动内核、文件系统、账户服务及桌面环境。
            // 保持桌面隐藏，直到引导动画结束，避免提前显示登录界面。
            await bootstrapParallelOS({
                container,
                version: this.config.system.version,
                build: this.config.system.build,
                debug: Boolean(this.config.boot.enableDebug),
                requireAuth: true
            });

            this.log("ParallelOS 系统服务及桌面初始化完成。", "success");

        }

        /**
         * 启动主流程
         */

        async start() {

            if (this.running) {

                return;

            }

            this.running = true;

            this.startTime = performance.now();

            try {

                this.setProgress(
                    0,
                    "正在启动 ParallelOS..."
                );

                this.loadConfiguration();

                this.log(
                    "Bootloader started."
                );

                const delay =
                    this.config.boot.enableAnimation
                        ? this.config.boot.stageDelay
                        : 0;

                await this.sleep(delay * 2);

                if (this.failed) return;

                // 引导阶段
                const stages = [

                    {
                        progress: 12,
                        message: "正在检测运行环境...",
                        action: () => this.detectEnvironment()
                    },

                    {
                        progress: 28,
                        message: "正在检查系统兼容性...",
                        action: () => this.checkCompatibility()
                    },

                    {
                        progress: 45,
                        message: "正在初始化运行时...",
                        action: () => this.initializeRuntime()
                    },

                    {
                        progress: 62,
                        message: "正在初始化界面...",
                        action: () => this.initializeInterface()
                    },

                    {
                        progress: 80,
                        message: "正在检查系统核心...",
                        action: () => this.initializeKernel()
                    },

                    {
                        progress: 94,
                        message: "正在完成启动准备...",
                        action: () => {

                            this.log(
                                "Boot stages completed.",
                                "success"
                            );

                        }
                    }

                ];

                for (const stage of stages) {

                    if (this.failed) return;

                    this.setProgress(
                        stage.progress,
                        stage.message
                    );

                    this.log(stage.message);

                    await stage.action();

                    await this.sleep(delay);

                }

                if (this.failed) return;

                this.setProgress(
                    100,
                    "启动完成"
                );

                this.runtime.bootDuration =
                    performance.now() - this.startTime;

                this.log(
                    `Boot completed in ${
                        this.getElapsedTime()
                    } seconds.`,
                    "success"
                );

                if (this.config.boot.enableAnimation) {

                    await this.sleep(
                        this.config.boot.finishDelay
                    );

                }

                if (this.failed) return;

                await this.finish();

            } catch (error) {

                this.handleError(error);

            }

        }

        /**
         * 完成引导
         */

        async finish() {

            if (this.failed) return;

            const container = document.getElementById("desktop-root");

            if (!container || !container.firstElementChild) {
                throw new Error("DESKTOP_MOUNT_FAILED: 桌面环境未正确挂载");
            }

            this.welcomeScreen.hidden = true;
            this.errorScreen.hidden = true;

            this.screen.classList.add(
                "boot-finished"
            );

            if (this.config.boot.enableAnimation) {

                await this.sleep(700);

            }

            if (this.failed) return;

            this.screen.hidden = true;
            container.hidden = false;

            this.runtime.initialized = true;
            this.runtime.status = "ready";
            this.running = false;

            this.log("已进入 ParallelOS 系统环境。", "success");

            // 广播引导完成事件

            window.dispatchEvent(

                new CustomEvent(
                    "parallelos:boot-complete",
                    {
                        detail: {

                            duration:
                                this.runtime.bootDuration,

                            version:
                                this.config.system.version

                        }
                    }
                )

            );

        }

        /**
         * 临时欢迎界面
         */

        showWelcomeScreen() {

            const system = this.config.system;

            const env = this.runtime.environment;

            const information = [

                [
                    "系统名称",
                    system.name
                ],

                [
                    "系统版本",
                    `${system.version} ${system.channel}`
                ],

                [
                    "内部版本",
                    system.build
                ],

                [
                    "系统架构",
                    system.architecture
                ],

                [
                    "屏幕分辨率",
                    `${env.screenWidth} × ${env.screenHeight}`
                ],

                [
                    "逻辑处理器",
                    env.logicalProcessors ?? "未知"
                ],

                [
                    "网络状态",
                    env.online ? "在线" : "离线"
                ],

                [
                    "引导耗时",
                    `${
                        (
                            this.runtime.bootDuration / 1000
                        ).toFixed(2)
                    } 秒`
                ]

            ];

            this.systemInformation.replaceChildren();

            for (const [name, value] of information) {

                const row =
                    document.createElement("div");

                row.textContent =
                    `${name}：${value}`;

                this.systemInformation.appendChild(row);

            }

            this.welcomeScreen.hidden = false;

        }

        /**
         * 启动异常处理
         */

        handleError(error) {

            if (this.failed) {

                return;

            }

            this.failed = true;

            this.running = false;

            if (this.runtime) {

                this.runtime.status = "error";

                this.runtime.initialized = false;

            }

            const message =
                error instanceof Error
                    ? error.message
                    : String(error);

            this.log(
                message,
                "error"
            );

            this.screen.hidden = true;

            this.welcomeScreen.hidden = true;

            this.errorScreen.hidden = false;

            this.errorMessage.textContent = [

                "STOP CODE: PARALLELOS_BOOT_FAILURE",

                "",

                `ERROR: ${message}`,

                "",

                `TIME: ${new Date().toLocaleString()}`,

                "",

                "请检查系统文件是否完整。"

            ].join("\n");

            console.error(
                "[ParallelOS Boot Failure]",
                error
            );

        }

        /**
         * 重启 WebOS
         */

        restart() {

            window.location.reload();

        }

    }

    /**
     * 启动 ParallelOS
     */

    const bootloader = new Bootloader();

    window.ParallelOS =
        window.ParallelOS || {};

    window.ParallelOS.Bootloader = bootloader;

    bootloader.start();

})();
