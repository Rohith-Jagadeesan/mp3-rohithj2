var User = require('../models/user');
var Task = require('../models/task');

module.exports = function (router) {

    // Base route for /api/users
    var usersRoute = router.route('/users');

    // GET all users
    usersRoute.get(function (req, res) {
        try {
            // Parse query parameters
            var whereQuery = req.query.where ? JSON.parse(req.query.where) : {};
            var sortQuery = req.query.sort ? JSON.parse(req.query.sort) : {};
            var selectQuery = req.query.select ? JSON.parse(req.query.select) : {};
            var skipQuery = req.query.skip ? parseInt(req.query.skip) : 0;
            var limitQuery = req.query.limit ? parseInt(req.query.limit) : 0; // 0 means no limit for users
            var countQuery = req.query.count === 'true';

            // If count is requested, return count only
            if (countQuery) {
                User.countDocuments(whereQuery, function (err, count) {
                    if (err) {
                        return res.status(500).json({
                            message: "Error retrieving user count",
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
                var query = User.find(whereQuery)
                    .sort(sortQuery)
                    .select(selectQuery)
                    .skip(skipQuery)
                    .limit(limitQuery);

                query.exec(function (err, users) {
                    if (err) {
                        return res.status(500).json({
                            message: "Error retrieving users",
                            data: {}
                        });
                    }
                    return res.status(200).json({
                        message: "OK",
                        data: users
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

    // POST - Create a new user
    usersRoute.post(function (req, res) {
        // Validate required fields
        if (!req.body.name || !req.body.email) {
            return res.status(400).json({
                message: "Name and email are required",
                data: {}
            });
        }

        var user = new User();
        user.name = req.body.name;
        user.email = req.body.email;

        // Ensure pendingTasks is an array
        var pendingTasks = req.body.pendingTasks || [];
        if (!Array.isArray(pendingTasks)) {
            pendingTasks = [];
        }
        user.pendingTasks = pendingTasks;

        user.save(function (err, savedUser) {
            if (err) {
                if (err.code === 11000) {
                    return res.status(400).json({
                        message: "User with this email already exists",
                        data: {}
                    });
                }
                return res.status(500).json({
                    message: "Error creating user",
                    data: {}
                });
            }
            return res.status(201).json({
                message: "User created successfully",
                data: savedUser
            });
        });
    });

    // Route for /api/users/:id
    var userRoute = router.route('/users/:id');

    // GET a specific user
    userRoute.get(function (req, res) {
        try {
            var selectQuery = req.query.select ? JSON.parse(req.query.select) : {};

            User.findById(req.params.id)
                .select(selectQuery)
                .exec(function (err, user) {
                    if (err || !user) {
                        return res.status(404).json({
                            message: "User not found",
                            data: {}
                        });
                    }
                    return res.status(200).json({
                        message: "OK",
                        data: user
                    });
                });
        } catch (err) {
            return res.status(400).json({
                message: "Invalid request",
                data: {}
            });
        }
    });

    // PUT - Replace entire user
    userRoute.put(function (req, res) {
        // Validate required fields
        if (!req.body.name || !req.body.email) {
            return res.status(400).json({
                message: "Name and email are required",
                data: {}
            });
        }

        User.findById(req.params.id, function (err, user) {
            if (err || !user) {
                return res.status(404).json({
                    message: "User not found",
                    data: {}
                });
            }

            var oldPendingTasks = user.pendingTasks || [];
            var newPendingTasks = req.body.pendingTasks || [];

            // Ensure newPendingTasks is an array
            if (!Array.isArray(newPendingTasks)) {
                newPendingTasks = [];
            }

            // Update user fields
            user.name = req.body.name;
            user.email = req.body.email;
            user.pendingTasks = newPendingTasks;

            user.save(function (err, updatedUser) {
                if (err) {
                    if (err.code === 11000) {
                        return res.status(400).json({
                            message: "User with this email already exists",
                            data: {}
                        });
                    }
                    return res.status(500).json({
                        message: "Error updating user",
                        data: {}
                    });
                }

                // Handle two-way reference: Update tasks that were removed from pendingTasks
                var removedTasks = oldPendingTasks.filter(function (taskId) {
                    return newPendingTasks.indexOf(taskId) === -1;
                });

                var addedTasks = newPendingTasks.filter(function (taskId) {
                    return oldPendingTasks.indexOf(taskId) === -1;
                });

                // Unassign removed tasks
                if (removedTasks.length > 0) {
                    Task.updateMany(
                        { _id: { $in: removedTasks } },
                        { $set: { assignedUser: "", assignedUserName: "unassigned" } },
                        function (err) {
                            if (err) {
                                console.error("Error unassigning tasks:", err);
                            }
                        }
                    );
                }

                // Assign added tasks
                if (addedTasks.length > 0) {
                    Task.updateMany(
                        { _id: { $in: addedTasks } },
                        { $set: { assignedUser: user._id.toString(), assignedUserName: user.name } },
                        function (err) {
                            if (err) {
                                console.error("Error assigning tasks:", err);
                            }
                        }
                    );
                }

                return res.status(200).json({
                    message: "User updated successfully",
                    data: updatedUser
                });
            });
        });
    });

    // DELETE a user
    userRoute.delete(function (req, res) {
        User.findByIdAndDelete(req.params.id, function (err, user) {
            if (err || !user) {
                return res.status(404).json({
                    message: "User not found",
                    data: {}
                });
            }

            // Handle two-way reference: Unassign all tasks assigned to this user
            if (user.pendingTasks && user.pendingTasks.length > 0) {
                Task.updateMany(
                    { _id: { $in: user.pendingTasks } },
                    { $set: { assignedUser: "", assignedUserName: "unassigned" } },
                    function (err) {
                        if (err) {
                            console.error("Error unassigning tasks:", err);
                        }
                    }
                );
            }

            return res.status(200).json({
                message: "User deleted successfully",
                data: user
            });
        });
    });

    return router;
};
