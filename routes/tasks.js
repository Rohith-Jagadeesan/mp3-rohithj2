var Task = require('../models/task');
var User = require('../models/user');

module.exports = function (router) {

    // Base route for /api/tasks
    var tasksRoute = router.route('/tasks');

    // GET all tasks
    tasksRoute.get(function (req, res) {
        try {
            // Parse query parameters
            var whereQuery = req.query.where ? JSON.parse(req.query.where) : {};
            var sortQuery = req.query.sort ? JSON.parse(req.query.sort) : {};
            var selectQuery = req.query.select ? JSON.parse(req.query.select) : {};
            var skipQuery = req.query.skip ? parseInt(req.query.skip) : 0;
            var limitQuery = req.query.limit ? parseInt(req.query.limit) : 100; // Default 100 for tasks
            var countQuery = req.query.count === 'true';

            // If count is requested, return count only
            if (countQuery) {
                Task.countDocuments(whereQuery, function (err, count) {
                    if (err) {
                        return res.status(500).json({
                            message: "Error retrieving task count",
                            data: {}
                        });
                    }
                    return res.status(200).json({
                        message: "OK",
                        data: count
                    });
                });
            } else {
                // Build query
                var query = Task.find(whereQuery)
                    .sort(sortQuery)
                    .select(selectQuery)
                    .skip(skipQuery)
                    .limit(limitQuery);

                query.exec(function (err, tasks) {
                    if (err) {
                        return res.status(500).json({
                            message: "Error retrieving tasks",
                            data: {}
                        });
                    }
                    return res.status(200).json({
                        message: "OK",
                        data: tasks
                    });
                });
            }
        } catch (err) {
            return res.status(400).json({
                message: "Invalid query parameters",
                data: {}
            });
        }
    });

    // POST - Create a new task
    tasksRoute.post(function (req, res) {
        // Validate required fields
        if (!req.body.name || !req.body.deadline) {
            return res.status(400).json({
                message: "Name and deadline are required",
                data: {}
            });
        }

        var task = new Task();
        task.name = req.body.name;
        task.description = req.body.description || "";
        task.deadline = req.body.deadline;
        task.completed = req.body.completed !== undefined ? req.body.completed : false;
        task.assignedUser = req.body.assignedUser || "";
        task.assignedUserName = req.body.assignedUserName || "unassigned";

        task.save(function (err, savedTask) {
            if (err) {
                return res.status(500).json({
                    message: "Error creating task",
                    data: {}
                });
            }

            // If task is assigned to a user, update user's pendingTasks
            if (savedTask.assignedUser && savedTask.assignedUser !== "") {
                User.findById(savedTask.assignedUser, function (err, user) {
                    if (!err && user) {
                        if (user.pendingTasks.indexOf(savedTask._id.toString()) === -1) {
                            user.pendingTasks.push(savedTask._id.toString());
                            user.save();
                        }
                    }
                });
            }

            return res.status(201).json({
                message: "Task created successfully",
                data: savedTask
            });
        });
    });

    // Route for /api/tasks/:id
    var taskRoute = router.route('/tasks/:id');

    // GET a specific task
    taskRoute.get(function (req, res) {
        try {
            var selectQuery = req.query.select ? JSON.parse(req.query.select) : {};

            Task.findById(req.params.id)
                .select(selectQuery)
                .exec(function (err, task) {
                    if (err || !task) {
                        return res.status(404).json({
                            message: "Task not found",
                            data: {}
                        });
                    }
                    return res.status(200).json({
                        message: "OK",
                        data: task
                    });
                });
        } catch (err) {
            return res.status(400).json({
                message: "Invalid request",
                data: {}
            });
        }
    });

    // PUT - Replace entire task
    taskRoute.put(function (req, res) {
        // Validate required fields
        if (!req.body.name || !req.body.deadline) {
            return res.status(400).json({
                message: "Name and deadline are required",
                data: {}
            });
        }

        Task.findById(req.params.id, function (err, task) {
            if (err || !task) {
                return res.status(404).json({
                    message: "Task not found",
                    data: {}
                });
            }

            var oldAssignedUser = task.assignedUser;
            var newAssignedUser = req.body.assignedUser || "";

            // Update task fields
            task.name = req.body.name;
            task.description = req.body.description || "";
            task.deadline = req.body.deadline;
            task.completed = req.body.completed !== undefined ? req.body.completed : false;
            task.assignedUser = newAssignedUser;
            task.assignedUserName = req.body.assignedUserName || "unassigned";

            task.save(function (err, updatedTask) {
                if (err) {
                    return res.status(500).json({
                        message: "Error updating task",
                        data: {}
                    });
                }

                // Handle two-way reference
                var taskId = updatedTask._id.toString();

                // If assigned user changed
                if (oldAssignedUser !== newAssignedUser) {
                    // Remove from old user's pendingTasks
                    if (oldAssignedUser && oldAssignedUser !== "") {
                        User.findById(oldAssignedUser, function (err, user) {
                            if (!err && user) {
                                var index = user.pendingTasks.indexOf(taskId);
                                if (index > -1) {
                                    user.pendingTasks.splice(index, 1);
                                    user.save();
                                }
                            }
                        });
                    }

                    // Add to new user's pendingTasks
                    if (newAssignedUser && newAssignedUser !== "") {
                        User.findById(newAssignedUser, function (err, user) {
                            if (!err && user) {
                                if (user.pendingTasks.indexOf(taskId) === -1) {
                                    user.pendingTasks.push(taskId);
                                    user.save();
                                }
                            }
                        });
                    }
                }

                return res.status(200).json({
                    message: "Task updated successfully",
                    data: updatedTask
                });
            });
        });
    });

    // DELETE a task
    taskRoute.delete(function (req, res) {
        Task.findByIdAndDelete(req.params.id, function (err, task) {
            if (err || !task) {
                return res.status(404).json({
                    message: "Task not found",
                    data: {}
                });
            }

            // Handle two-way reference: Remove task from user's pendingTasks
            if (task.assignedUser && task.assignedUser !== "") {
                User.findById(task.assignedUser, function (err, user) {
                    if (!err && user) {
                        var index = user.pendingTasks.indexOf(task._id.toString());
                        if (index > -1) {
                            user.pendingTasks.splice(index, 1);
                            user.save();
                        }
                    }
                });
            }

            return res.status(200).json({
                message: "Task deleted successfully",
                data: task
            });
        });
    });

    return router;
};
